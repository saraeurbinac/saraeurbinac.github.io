/*
	Nombre y etiquetas junto al ratón (slider de Work): el nombre en una píldora negra y sus etiquetas alrededor.
	Solo con ratón: en táctil no sale.

	new HoverTags(zona, selector, datos)
		datos(elemento)   devuelve { id, title, tags: [...] } del elemento bajo el ratón
		toggle(true / false)   enciende o apaga · pause(true / false)   lo esconde un rato

	Las etiquetas ocupan 6 sitios fijos alrededor del nombre, que se llenan en el orden de SLOTS para que siempre quede
	equilibrado (con 1, arriba; con 2, arriba y abajo; con 4, una a cada lado). De 6 en adelante no se muestran.
	Cada sitio se calcula con el tamaño real del nombre y de las etiquetas, así que no se pisan aunque sean largos.
	El nombre y cada etiqueta siguen al ratón con un retraso distinto (LAG).
*/

const GAP = 8;               // px entre el nombre y las etiquetas
const LIFT = 14;             // px del ratón al nombre (va encima, para no tapar lo que se señala)
const MARGIN = 12;           // px que se dejan hasta el borde de la ventana
const LAG = { title: 0.09, tags: [0.14, 0.17, 0.12, 0.19, 0.15, 0.21] };   // s que tarda en alcanzar al ratón
const SWAP = 180;            // ms: salen las de un proyecto antes de que entren las del siguiente
const SLOTS = ['top-left', 'bottom-right', 'left', 'right', 'top-right', 'bottom-left'];

// centro de cada etiqueta respecto al del nombre (w, h: tamaño del nombre; t: el de la etiqueta; used: sitios ocupados)
function place(slot, { w, h }, t, used) {
	const top = -(h + t.h) / 2 - GAP;
	const bottom = (h + t.h) / 2 + GAP + 6;   // un poco más, para que asome el puntero
	const alone = (other) => !used.includes(other);
	switch (slot) {
		// arriba: una a cada lado del centro; si solo hay una, casi centrada
		case 'top-left': return { x: alone('top-right') ? -w * 0.12 : -t.w / 2 - GAP / 2 - w * 0.06, y: top };
		case 'top-right': return { x: t.w / 2 + GAP / 2 - w * 0.06, y: top };
		// a los lados: algo descolocadas en vertical, sin llegar a las de arriba ni a las de abajo
		case 'left': return { x: -(w + t.w) / 2 - GAP, y: -2 };
		case 'right': return { x: (w + t.w) / 2 + GAP, y: 5 };
		// abajo: a los lados del puntero, que queda en el centro
		case 'bottom-left': return { x: -t.w / 2 - GAP, y: bottom };
		default: return { x: t.w / 2 + GAP * 2.5, y: bottom };
	}
}

export default class HoverTags {
	constructor(zone, selector, data) {
		this.zone = zone;
		this.selector = selector;
		this.data = data;
		this.on = false;
		this.paused = false;
		this.id = '';            // lo que se está mostrando
		this.mouse = null;       // último sitio del ratón
		this.parts = [];         // [{ el, dx, dy, lag, x, y }]
		this.box = { left: 0, right: 0, top: 0, bottom: 0 };

		this.el = document.createElement('div');
		this.el.className = 'hover-tags';
		this.el.setAttribute('aria-hidden', 'true');
		document.body.append(this.el);

		window.addEventListener('pointermove', (e) => {
			this.mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
			this.check();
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
		const data = item && this.data(item);
		this.show(data || null);
		if (this.on && !this.raf) {
			this.last = performance.now();
			this.raf = requestAnimationFrame(this.tick);
		}
	}

	show(data) {
		const id = data ? data.id : '';
		if (id === this.id) return;
		const swap = !!this.id && !!id;
		this.id = id;
		clearTimeout(this.timer);
		this.el.classList.remove('is-in');
		if (!data) return;
		// si había otro proyecto, primero salen sus etiquetas
		this.timer = setTimeout(() => this.build(data), swap ? SWAP : 0);
	}

	build({ title, tags }) {
		this.el.innerHTML = '';
		const part = (cls, text) => {
			const el = document.createElement('div');
			const inner = document.createElement('span');
			el.className = 'hover-tags-item';
			inner.className = cls;
			inner.textContent = text;
			el.append(inner);
			this.el.append(el);
			// en varias líneas, la píldora se ajusta a la más larga
			const range = document.createRange();
			range.selectNodeContents(inner);
			const lines = [...range.getClientRects()];
			if (lines.length > 1) {
				const scale = inner.getBoundingClientRect().width / inner.offsetWidth || 1;   // está encogida hasta que entra
				const { paddingLeft, paddingRight } = getComputedStyle(inner);
				inner.style.width = `${Math.ceil(Math.max(...lines.map((r) => r.width)) / scale + parseFloat(paddingLeft) + parseFloat(paddingRight)) + 1}px`;
			}
			return { el, w: el.offsetWidth, h: el.offsetHeight };
		};
		const name = part('hover-tags-title', title);
		const used = SLOTS.slice(0, tags.length);
		const list = tags.slice(0, SLOTS.length).map((tag) => part('hover-tags-tag tag', tag));
		const lift = -name.h / 2 - LIFT;
		this.parts = [{ ...name, dx: 0, dy: lift, lag: LAG.title }];
		list.forEach((t, i) => {
			const { x, y } = place(SLOTS[i], name, t, used);
			t.el.style.setProperty('--i', i);
			this.parts.push({ ...t, dx: x, dy: y + lift, lag: LAG.tags[i] });
		});
		// lo que ocupa el conjunto, para que no se salga de la ventana
		this.box = {
			left: Math.min(...this.parts.map((p) => p.dx - p.w / 2)),
			right: Math.max(...this.parts.map((p) => p.dx + p.w / 2)),
			top: Math.min(...this.parts.map((p) => p.dy - p.h / 2)),
			bottom: Math.max(...this.parts.map((p) => p.dy + p.h / 2)),
		};
		const at = this.target();
		this.parts.forEach((p) => {
			p.x = at.x;
			p.y = at.y;
		});
		this.render();
		void this.el.offsetWidth;   // que la entrada empiece desde cero
		this.el.classList.add('is-in');
	}

	target() {
		const { x, y } = this.mouse || this.lastMouse || { x: 0, y: 0 };
		this.lastMouse = { x, y };
		const { left, right, top, bottom } = this.box;
		const fit = (v, min, max) => (min > max ? (min + max) / 2 : Math.min(Math.max(v, min), max));
		return { x: fit(x, MARGIN - left, window.innerWidth - MARGIN - right), y: fit(y, MARGIN - top, window.innerHeight - MARGIN - bottom) };
	}

	render() {
		this.parts.forEach((p) => {
			p.el.style.transform = `translate3d(${p.x + p.dx - p.w / 2}px, ${p.y + p.dy - p.h / 2}px, 0)`;
		});
	}

	tick(now) {
		this.raf = null;
		if (!this.on) return;
		const dt = Math.min((now - this.last) / 1000, 0.1);
		this.last = now;
		// el slider se mueve aunque el ratón esté quieto
		if (this.mouse && now - (this.checked || 0) > 120) {
			this.checked = now;
			this.check();
		}
		if (this.parts.length) {
			const at = this.target();
			this.parts.forEach((p) => {
				const k = 1 - Math.exp(-dt / p.lag * 1.6);
				p.x += (at.x - p.x) * k;
				p.y += (at.y - p.y) * k;
			});
			this.render();
		}
		if (!this.raf) this.raf = requestAnimationFrame(this.tick);
	}
}
