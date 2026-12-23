/*
	Nombre y etiquetas junto al ratón (slider de Work): un bloque negro con el nombre y, debajo, un tag que va rotando por las etiquetas.
	Solo con ratón: en táctil no sale.

	new HoverTags(zona, selector, datos)
		datos(elemento)   devuelve { id, title, tags: [...] } del elemento bajo el ratón
		toggle(true / false)   enciende o apaga · pause(true / false)   lo esconde un rato

	Van centrados encima del puntero y pegados a él, sin retraso. Cerca del borde de la ventana se quedan dentro.
	Con una sola etiqueta, no rota.
	Al pasar de un proyecto a otro cambia el texto sin volver a entrar.
*/

const LIFT = 12;       // px del ratón a los bloques
const MARGIN = 12;     // px que se dejan hasta el borde de la ventana
const ROTATE = 1100;   // ms que se ve cada etiqueta (incluye el cambio, .4s en main.css)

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
		clearInterval(this.timer);
		if (data) this.build(data);
		this.el.classList.toggle('is-in', !!data);
	}

	build({ title, tags }) {
		const add = (parent, cls, text = '') => {
			const el = document.createElement('div');
			el.className = cls;
			el.textContent = text;
			parent.append(el);
			return el;
		};
		this.box.replaceChildren();
		const name = add(this.box, 'hover-tags-title', title);
		this.el.style.width = '';
		let w = name.offsetWidth;
		if (tags.length) {
			this.tag = add(this.box, 'hover-tags-tag tag');
			// la primera ya está puesta (con .is-current desde el principio no hace la animación de entrada)
			this.items = tags.map((tag, i) => add(this.tag, `hover-tags-txt${i ? '' : ' is-current'}`, tag));
			const { paddingLeft, paddingRight } = getComputedStyle(this.tag);
			this.widths = this.items.map((el) => el.offsetWidth + 1 + parseFloat(paddingLeft) + parseFloat(paddingRight));
			w = Math.max(w, ...this.widths);
			this.current = 0;
			this.tag.style.width = `${this.widths[0]}px`;
			if (tags.length > 1) this.timer = setInterval(() => this.rotate(), ROTATE);
		}
		// ancho fijo (el de la pieza más larga): al rotar, el conjunto no se mueve
		this.el.style.width = `${Math.ceil(w)}px`;
		this.w = this.el.offsetWidth;
		this.h = this.el.offsetHeight;
		this.render();
	}

	// la etiqueta que se ve sale hacia arriba y la siguiente entra desde abajo; el tag se ajusta a su ancho
	rotate() {
		this.items.forEach((el) => el.classList.remove('is-out'));
		void this.tag.offsetWidth;   // la que salió vuelve abajo antes de entrar otra vez (si solo hay dos)
		this.items[this.current].classList.replace('is-current', 'is-out');
		this.current = (this.current + 1) % this.items.length;
		this.items[this.current].classList.add('is-current');
		this.tag.style.width = `${this.widths[this.current]}px`;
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
