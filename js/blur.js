/*
	Desenfoque gaussiano en la GPU (lo usan el halftone de la home y Play)
	Sustituye a ctx.filter = 'blur()' del canvas 2D, que Safari no tiene: así se ve igual en todos los navegadores.

	const blur = new TextBlur(renderer, { finish, uniforms });
	const texture = blur.render(source, [b1, b2, b3]);
		source     CanvasTexture con el texto en blanco sobre negro (con generateMipmaps)
		b1, b2, b3 los tres desenfoques en px (como los de blur() de CSS)
		texture    r, g, b = el texto con cada desenfoque
	finish (opcional): código glsl con vec3 finish(vec3 s, vec2 p), para mezclar los tres (p: px del lienzo)
*/

import * as THREE from 'three';

const TAPS = 24;       // muestras a cada lado
const MAX_SIGMA = 8;   // con desenfoques mayores se trabaja a menos resolución (no se nota: ya está borroso)

const vertexShader = /* glsl */ `
	varying vec2 vUv;
	void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const gaussShader = /* glsl */ `
	precision highp float;
	varying vec2 vUv;
	uniform sampler2D uTex;
	uniform vec2 uStep;
	uniform float uSigma;
	void main() {
		float sum = 0.0, total = 0.0;
		for (int i = -${TAPS}; i <= ${TAPS}; i++) {
			float x = float(i);
			float w = exp(-x * x / (2.0 * uSigma * uSigma));
			sum += texture2D(uTex, vUv + uStep * x).r * w;
			total += w;
		}
		gl_FragColor = vec4(vec3(sum / total), 1.0);
	}
`;

const mixShader = (finish) => /* glsl */ `
	precision highp float;
	varying vec2 vUv;
	uniform sampler2D uA;
	uniform sampler2D uB;
	uniform sampler2D uC;
	${finish || 'vec3 finish(vec3 s, vec2 p) { return s; }'}
	void main() {
		vec3 s = vec3(texture2D(uA, vUv).r, texture2D(uB, vUv).r, texture2D(uC, vUv).r);
		gl_FragColor = vec4(finish(s, gl_FragCoord.xy), 1.0);
	}
`;

const target = () => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });

export default class TextBlur {
	constructor(renderer, { finish, uniforms = {} } = {}) {
		this.renderer = renderer;
		this.scene = new THREE.Scene();
		this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
		const material = (fragmentShader, u) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
		this.gauss = material(gaussShader, { uTex: { value: null }, uStep: { value: new THREE.Vector2() }, uSigma: { value: 1 } });
		this.levels = [0, 1, 2].map(() => ({ h: target(), v: target() }));   // pasada horizontal y vertical
		const [a, b, c] = this.levels;
		this.mix = material(mixShader(finish), { uA: { value: a.v.texture }, uB: { value: b.v.texture }, uC: { value: c.v.texture }, ...uniforms });
		this.out = target();
		this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.gauss);
		this.scene.add(this.quad);
	}

	pass(material, to) {
		this.quad.material = material;
		this.renderer.setRenderTarget(to);
		this.renderer.render(this.scene, this.camera);
	}

	render(source, blurs) {
		const { width, height } = source.image;
		const u = this.gauss.uniforms;
		const scissor = this.renderer.getScissorTest();
		this.renderer.setScissorTest(false);
		blurs.forEach((px, i) => {
			const { h, v } = this.levels[i];
			let k = 1;
			while (px / k > MAX_SIGMA) k *= 2;
			const w = Math.max(1, Math.round(width / k));
			const t = Math.max(1, Math.round(height / k));
			h.setSize(w, t);
			v.setSize(w, t);
			u.uSigma.value = Math.max(px / k, 0.01);
			u.uTex.value = source;
			u.uStep.value.set(1 / w, 0);
			this.pass(this.gauss, h);
			u.uTex.value = h.texture;
			u.uStep.value.set(0, 1 / t);
			this.pass(this.gauss, v);
		});
		this.out.setSize(width, height);
		this.pass(this.mix, this.out);
		this.renderer.setRenderTarget(null);
		this.renderer.setScissorTest(scissor);
		return this.out.texture;
	}
}
