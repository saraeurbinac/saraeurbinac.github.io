/*
	Marquee (de 1-EstructuraHTML, sin jQuery)
	Cinta infinita. Se mueve con requestAnimationFrame (no con @keyframes) para poder
	frenarla con suavidad y congelarla en el sitio exacto (p. ej. al abrir un proyecto).

	HTML:
		<div class="unit-marquee" data-marquee-direction="left" data-marquee-speed="4" data-marquee-stop="true">
			<div class="unit-marquee-in">
				<div class="unit-marquee-item">...</div>
				<div class="unit-marquee-item">...</div>
			</div>
		</div>

	Atributos:
		data-marquee-direction   left (por defecto) o right
		data-marquee-speed       segundos que tarda en pasar un item (como en la plantilla). Por defecto 3
		data-marquee-stop        true: se para al pasar el ratón
		data-marquee-manual      no arranca solo: lo arranca el JS con play()
		data-marquee-scroll      true: se puede mover con scroll (rueda o trackpad) y, en táctil, arrastrando con el dedo;
		                         las dos con un poco de inercia. Un arrastre nunca cuenta como clic

	Los items originales se repiten (clones con .is-clone) hasta llenar el ancho.
	API: play(), stop() (frena), freeze() (para en seco), resume(), refresh() (si cambian los items)
*/

export default class Marquee {
	constructor(el) {
		this.el = el;
		this.track = el.querySelector('.unit-marquee-in');
		this.direction = el.dataset.marqueeDirection === 'right' ? 1 : -1;
		this.duration = parseFloat(el.dataset.marqueeSpeed) || 3;
		this.x = 0;              // desplazamiento actual en px
		this.speed = 0;          // velocidad actual (0-1)
		this.target = 0;         // velocidad a la que va (0-1)
		this.hovered = false;
		this.frozen = false;
		this.raf = null;
		this.last = 0;
		this.push = 0;           // px/s de inercia del scroll; se frena sola
		el.marquee = this;

		if (el.dataset.marqueeStop === 'true') {
			// solo ratón: en táctil, un toque dejaría la cinta parada
			el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { this.hovered = true; this.update(); } });
			el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { this.hovered = false; this.update(); } });
		}

		if (el.dataset.marqueeScroll === 'true') {
			this.bindScroll();
			this.bindTouch();
		}

		this.refresh();
		new ResizeObserver(() => this.measure()).observe(el);
		if (!el.hasAttribute('data-marquee-manual')) this.play();
	}

	// items originales (sin clones)
	get items() {
		return [...this.track.children].filter((item) => !item.classList.contains('is-clone'));
	}

	// vuelve a crear los clones (llamar si se cambian los items)
	refresh() {
		this.track.querySelectorAll('.is-clone').forEach((clone) => clone.remove());
		this.copies = 0;
		this.measure();
	}

	// ancho de una vuelta (los items originales) y clones necesarios para llenar el ancho
	measure() {
		const items = this.items;
		if (!items.length) return;
		const ratio = this.loop ? this.x / this.loop : 0;
		const first = items[0].getBoundingClientRect();
		const last = items[items.length - 1].getBoundingClientRect();
		const next = items[items.length - 1].nextElementSibling;
		// ancho de la vuelta: del primer item al primer clone (incluye los márgenes / gaps)
		this.loop = next ? next.getBoundingClientRect().left - first.left : last.right - first.left;
		if (!this.loop) return;

		const copies = Math.ceil(this.el.clientWidth / this.loop) + 1;
		while (this.copies < copies) {
			items.forEach((item) => {
				const clone = item.cloneNode(true);
				clone.classList.add('is-clone');
				clone.setAttribute('aria-hidden', 'true');
				clone.querySelectorAll('a, button').forEach((a) => a.setAttribute('tabindex', '-1'));
				this.track.append(clone);
			});
			this.copies++;
		}
		// con clones ya puestos, la vuelta se mide hasta el primero
		if (next === null && this.copies) return this.measure();
		this.x = ratio * this.loop;
		this.render();
	}

	render() {
		this.track.style.transform = `translate3d(${this.x}px, 0, 0)`;
	}

	update() {
		this.target = this.running && !this.hovered && !this.frozen && !this.touch ? 1 : 0;
		if (this.frozen) this.speed = this.push = 0;
		if (!this.raf && (this.target !== this.speed || this.push)) {
			this.last = performance.now();
			this.raf = requestAnimationFrame((t) => this.tick(t));
		}
	}

	tick(now) {
		const dt = Math.min((now - this.last) / 1000, 0.1);
		this.last = now;
		// acelera / frena con suavidad
		this.speed += (this.target - this.speed) * Math.min(dt * 4, 1);
		if (Math.abs(this.target - this.speed) < 0.001) this.speed = this.target;

		const items = this.items;
		const pxPerSecond = this.loop / items.length / this.duration;
		this.x += this.direction * pxPerSecond * this.speed * dt;
		// inercia del scroll
		if (this.push) {
			this.x += this.push * dt;
			this.push *= Math.exp(-dt * 5);
			if (Math.abs(this.push) < 5) this.push = 0;
		}
		this.wrap();
		this.render();

		this.raf = this.speed || this.target || this.push ? requestAnimationFrame((t) => this.tick(t)) : null;
	}

	// mantiene x dentro de una vuelta (-loop, 0]
	wrap() {
		if (!this.loop) return;
		this.x = ((this.x % this.loop) - this.loop) % this.loop;
		if (this.x <= -this.loop) this.x += this.loop;
	}

	// rueda / trackpad: el scroll horizontal (o vertical, con ratón normal) mueve la cinta
	bindScroll() {
		this.el.addEventListener('wheel', (e) => {
			if (this.frozen || !this.loop) return;
			const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
			if (!delta) return;
			e.preventDefault();
			// se mueve con suavidad (inercia): recorre en total lo mismo que el scroll
			const px = delta * (e.deltaMode === 1 ? 16 : 1);
			this.push = Math.max(-8000, Math.min(8000, this.push - px * 5));
			this.update();
		}, { passive: false });
	}

	// táctil: la cinta sigue al dedo y al soltar continúa con la velocidad que llevaba
	// (los clics de un arrastre se descartan: no abren el proyecto)
	bindTouch() {
		const START = 6;      // px que hay que moverse para que sea un arrastre y no un toque
		let dragged = false;
		const { el } = this;

		el.addEventListener('pointerdown', (e) => {
			if (e.pointerType === 'mouse') { dragged = false; return; }
			if (this.touch) { dragged = true; return; }   // segundo dedo: no es un toque
			dragged = false;
			if (this.frozen || !this.loop) return;
			if (this.push) dragged = true;   // tocar mientras se desliza solo la para
			this.push = 0;
			this.touch = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, drag: false };
			this.speed = 0;
			this.update();
		});
		el.addEventListener('pointermove', (e) => {
			const { touch } = this;
			if (!touch || e.pointerId !== touch.id || this.frozen) return;
			if (!touch.drag) {
				if (Math.hypot(e.clientX - touch.startX, e.clientY - touch.startY) < START) return;
				touch.drag = dragged = true;
				touch.x = e.clientX;
				touch.t = e.timeStamp;
				el.setPointerCapture(e.pointerId);
				return;
			}
			const dx = e.clientX - touch.x;
			const dt = Math.max(e.timeStamp - touch.t, 1) / 1000;
			touch.v += (dx / dt - touch.v) * 0.4;   // velocidad suavizada
			touch.x = e.clientX;
			touch.t = e.timeStamp;
			this.x += dx;
			this.wrap();
			this.render();
		});
		const end = (e) => {
			const { touch } = this;
			if (!touch || e.pointerId !== touch.id) return;
			this.touch = null;
			// si el dedo se había parado antes de soltar, no hay inercia
			if (touch.drag && !this.frozen && e.timeStamp - touch.t < 80) this.push = Math.max(-4000, Math.min(4000, touch.v));
			this.update();
		};
		// en window: con el dedo quieto no hay captura y podría soltarse fuera
		['pointerup', 'pointercancel'].forEach((type) => window.addEventListener(type, end));
		el.addEventListener('click', (e) => {
			if (!dragged) return;
			dragged = false;
			e.preventDefault();
			e.stopPropagation();
		}, true);
		el.addEventListener('dragstart', (e) => e.preventDefault());
	}

	play() { this.running = true; this.update(); }
	stop() { this.running = false; this.update(); }
	freeze() { this.frozen = true; this.update(); }
	resume() { this.frozen = false; this.update(); }
}
