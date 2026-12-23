/*
	Nombre y etiquetas junto al ratón (slider de Work): una sola píldora negra con el nombre y, debajo, las etiquetas como texto.
	Solo con ratón: en táctil no sale.

	new HoverTags(zona, selector, datos)
		datos(elemento)   devuelve { id, title, tags: [...] } del elemento bajo el ratón
		toggle(true / false)   enciende o apaga · pause(true / false)   lo esconde un rato

	Va centrada encima del puntero y pegada a él, sin retraso. Cerca del borde de la ventana se queda dentro.
	Al pasar de un proyecto a otro cambia el texto sin volver a entrar.
*/

const LIFT = 12;       // px del ratón a la píldora
const MARGIN = 12;     // px que se dejan hasta el borde de la ventana
const PER_LINE = 3;    // etiquetas por línea

export default class HoverTags {
	constructor(zone, selector, data) {
		this.zone = zone;
		this.selector = selector;
		this.data = data;
		this.on = false;
		this.paused = false;
		this.id = '';            // lo que se está mostrando
		this.mouse = null;       // último sitio del ratón

		this.el = document.createElement('div');
		this.el.className = 'hover-tags';
		this.el.setAttribute('aria-hidden', 'true');
		this.box = document.createElement('div');
		this.box.className = 'hover-tags-box';
		this.el.append(this.box);
		document.body.append(this.el);

		window.addEventListener('pointermove', (e) => {
			this.mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
			this.check();
			this.render();
		}, { passive: true });
		window.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') this.leave(); }, { passive: true });
		document.documentElement.addEventListener('pointerleave', () => this.leave());
		this.tick = this.tick.bind(this);
	}

	toggle(on) {
		this.on = on;
		this.check();
	}

	pause(paused) {
		this.paused = paused;
		this.check();
	}

	leave() {
		this.mouse = null;
		this.check();
	}

	// qué hay debajo del ratón (también cuando es el slider el que se mueve)
	check() {
		let item = null;
		if (this.on && !this.paused && this.mouse) {
			const under = document.elementFromPoint(this.mouse.x, this.mouse.y);
			item = under && this.zone.contains(under) ? under.closest(this.selector) : null;
		}
		this.show((item && this.data(item)) || null);
		if (this.on && !this.raf) this.raf = requestAnimationFrame(this.tick);
	}

	show(data) {
		const id = data ? data.id : '';
		if (id === this.id) return;
		this.id = id;
		if (data) this.build(data);
		this.el.classList.toggle('is-in', !!data);
	}

	build({ title, tags }) {
		const line = (cls, text) => {
			const el = document.createElement('span');
			el.className = cls;
			el.textContent = text;
			return el;
		};
		const lines = [];
		for (let i = 0; i < tags.length; i += PER_LINE) {
			lines.push(line('hover-tags-line', tags.slice(i, i + PER_LINE).join(', ') + (i + PER_LINE < tags.length ? ',' : '')));
		}
		this.box.replaceChildren(line('hover-tags-title', title), ...lines);
		this.w = this.el.offsetWidth;
		this.h = this.el.offsetHeight;
		this.render();
	}

	render() {
		if (!this.mouse || !this.w) return;
		const fit = (v, max) => Math.max(MARGIN, Math.min(v, max - MARGIN));
		const x = fit(this.mouse.x - this.w / 2, window.innerWidth - this.w);
		const y = fit(this.mouse.y - this.h - LIFT, window.innerHeight - this.h);
		this.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
	}

	// el slider se mueve aunque el ratón esté quieto: se vuelve a mirar qué hay debajo
	tick(now) {
		this.raf = null;
		if (!this.on) return;
		if (this.mouse && now - (this.checked || 0) > 120) {
			this.checked = now;
			this.check();
		}
		if (!this.raf) this.raf = requestAnimationFrame(this.tick);
	}
}
