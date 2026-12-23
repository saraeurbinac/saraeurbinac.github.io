/*
	Autor:
		Sara Urbina

	Index:
		0 -- Altura del header (--h-header)
		1 -- Halftone text
			1.1 -- Idioma (textos, botón ES / EN)
		2 -- View box (data-view="box")
			2.1 -- View window (data-view="window")
			2.2 -- View lines (data-view-lines)
			2.3 -- Vídeos
		3 -- Entrada: loader + tintas del header (C, M, Y, K) -> texto
			3.1 -- Header: líneas que rotan
		4 -- Hover (de 1-EstructuraHTML)
			4.1 -- Cursor
		5 -- Popup (data-popup)
			5.1 -- Menú de tintas (size-s)
			5.2 -- Urls de las secciones y los proyectos (/about, /work/capsa, /en/work...)
		6 -- Enlaces vacíos (href="#")
		7 -- Works: slider (marquee) + proyecto (data-popup="work")
		8 -- Play: espacio de juego (data-popup="play")
*/

import HalftoneText from './halftone.js';
import Marquee from './marquee.js';
import loadContent, { loadLight } from './content.js';
import { layoutCells, orderForMobile } from './grid.js';
import { createPlay } from './play.js';
import HoverTags from './hover-tags.js';
import { LANGS, tr, uiText, tagName, slugify, parsePath, buildPath } from './i18n.js';

// contenido (content.json, se edita en /admin): se lee antes de montar la web
// light: versiones ligeras de las fotos y vídeos de los proyectos (web.json, ver content.js)
const [content, light] = await Promise.all([loadContent(), loadLight()]);
const projects = (content.projects || []).map((p) => ({ ...p, slug: p.slug || slugify(tr(p.title, 'es')) }));

// foto de about y vídeo de contact, de content.json (los textos, en 1.1)
const about = content.about || {};
const aboutPhoto = document.querySelector('[data-content="about-photo"]');
if (aboutPhoto && about.photo) aboutPhoto.src = about.photo;
const contact = content.contact || {};
const contactVideo = document.querySelector('[data-content="contact-video"]');
if (contactVideo && contact.video) contactVideo.dataset.src = contact.video;


/* 0 -- Altura del header
	--h-header en :root = altura de .header en px.
	Se actualiza sola si el header cambia de tamaño (resize, textos, fuentes...).
	Uso en CSS: padding-top: var(--h-header);
*/

const header = document.querySelector('.header');
if (header) {
	const setHeaderHeight = () => {
		document.documentElement.style.setProperty('--h-header', `${header.offsetHeight}px`);
	};
	setHeaderHeight();
	// border-box: también salta si cambian el padding o el borde
	new ResizeObserver(setHeaderHeight).observe(header, { box: 'border-box' });
}


/* 1 -- Halftone text */

// autoIntro: false -> el texto espera a que terminen las tintas del header
const halftones = [...document.querySelectorAll('[data-halftone]')].map((el) => {
	el.halftone = new HalftoneText(el, { autoIntro: false });
	return el.halftone;
});

// el halftone deja de dibujar mientras algo lo tapa del todo (p. ej. la capa con blur de un proyecto)
// coverHalftone('nombre', true / false): se para si hay al menos una razón activa
const halftoneCovers = new Set();
function coverHalftone(reason, covered) {
	if (covered) halftoneCovers.add(reason);
	else halftoneCovers.delete(reason);
	halftones.forEach((h) => h.renderer && (halftoneCovers.size ? h.pause() : h.resume()));
}
const isSmall = () => getComputedStyle(document.documentElement).getPropertyValue('--size-s').trim() === 'true';


/* 1.1 -- Idioma
	El idioma sale de la url: español, o inglés si empieza por /en (js/i18n.js).
	Textos fijos: data-i18n y data-i18n-tip en el html. Los demás (about, contact, proyectos), de content.json.
	El botón del header (.header-lang) cambia de idioma sin recargar: se queda en la misma sección o proyecto.
*/

let { lang } = parsePath(location.pathname);
const t = (key) => uiText(content, key, lang);
const langBtn = document.querySelector('.header-lang');
const onLang = [];   // lo que tiene que volver a escribir sus textos al cambiar de idioma

// cambia el html de un bloque; si es data-view-lines (2.2) y ya estaba partido en líneas, se vuelve a partir
function setHtml(el, html) {
	if (!el || !html) return;
	const split = el.querySelector('[data-view="box"]');
	const shown = !!el.querySelector('[data-view="box"].view');
	el.innerHTML = html;
	if (split) splitContainer(el, shown);
}
const paragraphs = (value) => [].concat(tr(value, lang) || []).filter(Boolean).map((p) => `<p>${p}</p>`).join('');

function renderTexts() {
	document.documentElement.lang = lang;
	document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
	document.querySelectorAll('[data-i18n-tip]').forEach((el) => {
		el.dataset.cursorTxt = t(el.dataset.i18nTip);
		el.setAttribute('aria-label', el.dataset.cursorTxt);
	});
	setHtml(document.querySelector('[data-content="about-text"]'), paragraphs(about.text));
	setHtml(document.querySelector('[data-content="about-caption"]'), paragraphs(about.caption));
	setHtml(document.querySelector('[data-content="contact-caption"]'), paragraphs(contact.caption));
	// contact: texto a la izquierda y, a la derecha, los enlaces (correo y mensaje directo)
	const links = [
		contact.email && `<p><a href="mailto:${contact.email}">${tr(contact.emailLabel, lang) || contact.email}</a></p>`,
		tr(contact.dmLabel, lang) && `<p><a href="${contact.dm || '#'}"${contact.dm ? ' target="_blank" rel="noopener"' : ''}>${tr(contact.dmLabel, lang)}</a></p>`,
	].filter(Boolean).join('');
	if (contact.text) setHtml(document.querySelector('[data-content="contact-text"]'), `${paragraphs(contact.text)}<div class="f-col a-e">${links}</div>`);

	document.querySelectorAll('a.ink[data-popup]').forEach((ink) => { ink.href = buildPath({ lang, section: ink.dataset.popup }); });
	document.querySelectorAll('.header-logo').forEach((logo) => { logo.href = buildPath({ lang }); });

	if (langBtn) {
		const other = LANGS.find((l) => l !== lang);
		langBtn.hreflang = langBtn.lang = other;
		langBtn.setAttribute('aria-label', { es: 'Español', en: 'English' }[other]);
		langBtn.querySelector('.header-lang-l').textContent = langBtn.getAttribute('aria-label');
		langBtn.querySelector('.header-lang-s').textContent = other.toUpperCase();
	}
	onLang.forEach((fn) => fn());
}
renderTexts();

// los textos hacen un fundido corto al cambiar de idioma
const LANG_FADE = 250;   // ms
const LANG_PARTS = '.header-logo, .header-lang > *, .header-inks .txt, .box-text-in .unit-txt, .box-text-contact, .works-info-in, .play-label, .play-share, .play-controls-toggle .txt, .play-hint';
let langTimer;
function setLang(next, animate = true) {
	if (next === lang) return;
	lang = next;
	clearTimeout(langTimer);
	if (!animate) return renderTexts();
	const fades = [...document.querySelectorAll(LANG_PARTS)].map((el) => el.animate({ opacity: 0 }, { duration: LANG_FADE, fill: 'forwards' }));
	langTimer = setTimeout(() => {
		renderTexts();
		document.querySelectorAll(LANG_PARTS).forEach((el) => el.animate([{ opacity: 0, offset: 0 }], { duration: LANG_FADE }));
		fades.forEach((fade) => fade.cancel());
	}, LANG_FADE);
}

if (langBtn) langBtn.addEventListener('click', (e) => {
	if (e.metaKey || e.ctrlKey || e.shiftKey) return;
	e.preventDefault();
	setLang(LANGS.find((l) => l !== lang));
	updateRoute();
});


/* 2 -- View box (data-view="box")
	Añade .view cuando el elemento entra en pantalla.
	Los que tienen data-view-manual los controla el JS (ver loader).
*/

const viewObserver = new IntersectionObserver((entries) => {
	entries.forEach((entry) => {
		if (!entry.isIntersecting) return;
		entry.target.classList.add('view');
		viewObserver.unobserve(entry.target);
	});
}, { threshold: 0.2 });

// data-view-delay="0.2" -> retraso de la entrada en segundos
document.querySelectorAll('[data-view-delay]').forEach((el) => {
	el.style.setProperty('--view-delay', `${parseFloat(el.dataset.viewDelay) || 0}s`);
});

document.querySelectorAll('[data-view]:not([data-view-manual])').forEach((el) => viewObserver.observe(el));


/* 2.1 -- View window (data-view="window")
	Se abre y se cierra solo con CSS (main.css, 3.2): el JS solo pone y quita .view.
*/


/* 2.2 -- View lines (data-view-lines)
	Parte el texto en las líneas que pinta el navegador y mete cada una en un data-view="box".
	Va en un bloque de texto (p, h1...) o en un contenedor (.unit-txt): se parten todos sus p, h y li.
	Mantiene las etiquetas de dentro (strong, a...). Se vuelve a partir si cambia el ancho.
	Con data-view-manual las líneas las controla el JS (p. ej. data-popup); si no, entran al verse.
*/

const LINE_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li';
const linesSource = new WeakMap(); // html original de cada bloque, para volver a partir

function splitLines(block) {
	if (!linesSource.has(block)) linesSource.set(block, block.innerHTML);
	block.innerHTML = linesSource.get(block);

	// 1. cada palabra en un span, para saber en qué línea cae
	const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
	const nodes = [];
	while (walker.nextNode()) nodes.push(walker.currentNode);
	nodes.forEach((node) => {
		const frag = document.createDocumentFragment();
		node.data.split(/(\s+)/).forEach((part) => {
			if (!part) return;
			if (!part.trim()) return frag.append(part);
			const word = document.createElement('span');
			word.className = 'w';
			word.textContent = part;
			frag.append(word);
		});
		node.replaceWith(frag);
	});

	// 2. agrupar las palabras por su altura en la página
	const groups = [];
	let top = null;
	block.querySelectorAll('.w').forEach((word) => {
		const t = word.getBoundingClientRect().top;
		if (top === null || Math.abs(t - top) > 2) {
			groups.push([]);
			top = t;
		}
		groups[groups.length - 1].push(word);
	});

	// 3. sacar cada línea (con sus etiquetas) a su propia caja data-view="box"
	const range = document.createRange();
	const lines = groups.map((group) => {
		range.setStartBefore(group[0]);
		range.setEndAfter(group[group.length - 1]);
		// si la línea entera está dentro de una etiqueta (p. ej. un enlace), se copia para no perderla
		let parent = range.commonAncestorContainer;
		let content = range.extractContents();
		for (; parent !== block; parent = parent.parentNode) {
			if (parent.nodeType !== 1 || parent.className === 'w') continue;
			const wrap = parent.cloneNode(false);
			wrap.append(content);
			content = wrap;
		}
		return content;
	});
	block.textContent = '';
	return lines.map((frag) => {
		const box = document.createElement('span');
		const inner = document.createElement('span');
		box.dataset.view = 'box';
		inner.append(frag);
		box.append(inner);
		block.append(box);
		return box;
	});
}

// shown: las líneas aparecen ya colocadas (por defecto, si ya estaban dentro)
function splitContainer(container, shown = !!container.querySelector('[data-view="box"].view')) {
	const blocks = container.matches(LINE_BLOCKS) ? [container] : [...container.querySelectorAll(LINE_BLOCKS)];
	const manual = container.hasAttribute('data-view-manual');
	container.classList.add('is-resizing');
	blocks.forEach((block) => splitLines(block).forEach((box) => {
		if (manual) box.dataset.viewManual = '';
		if (shown) box.classList.add('view');
		else if (!manual) viewObserver.observe(box);
	}));
	container.offsetHeight; // aplica los cambios sin transición
	container.classList.remove('is-resizing');
}

const fontsReady = document.fonts ? document.fonts.ready : Promise.resolve();
fontsReady.then(() => {
	document.querySelectorAll('[data-view-lines]').forEach((container) => {
		splitContainer(container);
		let width = container.clientWidth;
		new ResizeObserver(() => {
			if (container.clientWidth === width) return;
			width = container.clientWidth;
			splitContainer(container);
		}).observe(container);
	});
});


/* 2.3 -- Vídeos (sin controles, en silencio y en bucle)
	Un vídeo solo se ve (.is-playing) cuando ya se está moviendo: hasta entonces se ve la imagen que tiene debajo, y no
	el reproductor del iPhone, que sale cuando iOS bloquea el autoplay (p. ej. con el modo de bajo consumo).
	En ese caso los vídeos arrancan con el primer toque en la pantalla.
*/

const wantedVideos = new Set();   // vídeos que deberían estar moviéndose

function loadVideo(video) {
	if (!video.dataset.src) return;
	video.src = video.dataset.src;
	video.removeAttribute('data-src');
}

// tries: si el navegador lo rechaza, se vuelve a intentar unas pocas veces (con el bajo consumo de Apple, hasta que se toca la página)
function playVideo(video, tries = 4) {
	loadVideo(video);
	video.muted = true;   // en los clones el atributo no siempre basta
	if (!video.dataset.watched) {
		video.dataset.watched = 'true';
		video.addEventListener('playing', () => video.classList.add('is-playing'));
	}
	wantedVideos.add(video);
	video.play().catch((err) => {
		if (err.name !== 'NotAllowedError' || tries < 1) return;
		setTimeout(() => wantedVideos.has(video) && video.paused && playVideo(video, tries - 1), 600);
	});
}
function pauseVideo(video) {
	wantedVideos.delete(video);
	if (!video.paused) video.pause();
}
// los que se han quedado parados arrancan con un toque, o al volver a la pestaña (el navegador los para al salir)
function wakeVideos() {
	if (document.hidden) return;
	wantedVideos.forEach((video) => {
		if (!video.isConnected) wantedVideos.delete(video);
		else if (video.paused) playVideo(video);
	});
}
['touchend', 'click', 'visibilitychange'].forEach((type) => document.addEventListener(type, wakeVideos, { passive: true }));

// de los vídeos de el, descarga los que están a punto de verse y mueve solo los que se ven
// (el iPhone no puede con muchos a la vez)
// root: la caja que los recorta, para mirar un poco más allá de sus bordes
function videoGroup(el, root = null) {
	let on = false;
	const near = new Set();
	const visible = new Set();
	const watch = (set, enter, leave, options) => new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
		if (isIntersecting) set.add(target);
		else set.delete(target);
		if (!isIntersecting) leave(target);
		else if (on) enter(target);
	}), options);
	const observers = [
		watch(near, loadVideo, () => {}, { root, rootMargin: '25% 60%' }),
		watch(visible, (video) => playVideo(video), pauseVideo, { threshold: 0.1 }),
	];
	return {
		// vuelve a mirar qué vídeos hay (si ha cambiado el contenido)
		refresh() {
			visible.forEach(pauseVideo);
			near.clear();
			visible.clear();
			observers.forEach((io) => {
				io.disconnect();
				el.querySelectorAll('video').forEach((video) => io.observe(video));
			});
		},
		toggle(value) {
			on = value;
			if (on) near.forEach(loadVideo);
			visible.forEach((video) => (on ? playVideo(video) : pauseVideo(video)));
		},
	};
}


/* 3 -- Entrada: loader + tintas del header (C, M, Y, K) -> texto */

const inks = document.querySelector('.header-inks');
const loaderCount = document.querySelector('[data-loader-count]');
const loaderNumber = document.querySelector('[data-loader-number]');
const loaderNext = [...document.querySelectorAll('[data-loader-next]')];

// contador 0-100% sincronizado con la animación CSS de las tintas (de la C hasta el final de la K)
function runCounter(anim) {
	if (!loaderNumber) return;
	const end = anim ? anim.effect.getComputedTiming().endTime : 0;
	const tick = () => {
		const t = end ? Math.min((anim.currentTime || 0) / end, 1) : 1;
		loaderNumber.textContent = `${Math.round(t * 100)}%`;
		if (t < 1) requestAnimationFrame(tick);
	};
	tick();
}

// promesa que se resuelve cuando la última tinta (K) termina de crecer
function playInks() {
	if (!inks) return Promise.resolve();
	inks.classList.remove('is-in');
	void inks.offsetWidth; // reinicia la animación CSS
	inks.classList.add('is-in');
	const last = inks.querySelector('.ink-k');
	const anim = last && last.getAnimations()[0];
	runCounter(anim);
	return anim ? anim.finished.catch(() => { }) : Promise.resolve();
}

// estado inicial del loader: entra el contador, el texto de abajo espera
function resetLoader() {
	loaderNext.forEach((el) => el.classList.remove('view', 'view-out'));
	if (loaderCount) {
		loaderCount.classList.remove('view', 'view-out');
		void loaderCount.offsetWidth;
		loaderCount.classList.add('view');
	}
}

// al llegar al 100%: el contador sale hacia arriba y entran las líneas desde abajo (con su data-view-delay)
function finishLoader() {
	if (loaderCount) loaderCount.classList.add('view-out');
	loaderNext.forEach((el) => el.classList.add('view'));
}

function playIntro() {
	halftones.forEach((h) => h.renderer && h.hideIntro());
	resetLoader();
	const ready = halftones.map((h) => h.ready || Promise.resolve());
	return Promise.all([playInks(), ...ready]).then(() => {
		finishLoader();
		// si se entra directamente en /play el texto no llega a salir: su sitio es del lienzo de Play
		if (parsePath(location.pathname).section !== 'play') halftones.forEach((h) => h.renderer && h.playIntro());
	});
}

const intro = playIntro();


/* 3.1 -- Header: líneas que rotan (.header-rotate)
	Cada ROTATE_EVERY s pasa a la siguiente línea (la que se ve sale hacia arriba y la nueva entra desde abajo,
	como data-view="box"). La primera, ROTATE_EVERY s después de que termine el loader (cuando el header recibe .view).
	Al pasar el ratón por .header-logo cambia a la otra al momento, y no vuelve a rotar hasta que el ratón sale.
*/

const ROTATE_EVERY = 5;
const rotate = document.querySelector('.header-rotate');

if (rotate && rotate.children.length > 1) {
	const lines = [...rotate.children];
	const logo = rotate.closest('.header-logo');
	let index = Math.max(0, lines.findIndex((l) => l.classList.contains('is-current')));
	let timer;
	let hovering = false;

	function next() {
		if (!rotate.classList.contains('view')) return;   // todavía no ha entrado el header
		rotate.classList.add('is-rotating');
		const out = lines[index];
		index = (index + 1) % lines.length;
		const line = lines[index];
		// la nueva vuelve abajo sin animación (pudo salir hacia arriba en una vuelta anterior) y entra
		line.classList.add('is-reset');
		line.classList.remove('is-out');
		void line.offsetWidth;
		line.classList.remove('is-reset');
		out.classList.remove('is-current');
		out.classList.add('is-out');
		line.classList.add('is-current');
	}
	function play() {
		clearInterval(timer);
		if (!hovering && rotate.classList.contains('view')) timer = setInterval(next, ROTATE_EVERY * 1000);
	}

	if (logo) {
		logo.addEventListener('mouseenter', () => {
			hovering = true;
			clearInterval(timer);
			next();
		});
		logo.addEventListener('mouseleave', () => {
			hovering = false;
			play();
		});
	}
	// empieza a contar cuando ha terminado el loader (antes no hay nada que rotar)
	if (rotate.classList.contains('view')) play();
	else {
		const wait = new MutationObserver(() => {
			if (!rotate.classList.contains('view')) return;
			wait.disconnect();
			play();
		});
		wait.observe(rotate, { attributes: true, attributeFilter: ['class'] });
	}
}


/* 4 -- Hover (de 1-EstructuraHTML, sin jQuery)
	Desktop: añade .hover a enlaces, botones, inputs y .cta al pasar el ratón
	(y a #cursor si existe). Mobile: añade .mobile-device al html.
*/

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
const HOVER = 'a, button, input, select, textarea, .cta';
const cursor = document.querySelector('#cursor');

if (isMobile) {
	document.documentElement.classList.add('mobile-device');
} else {
	// igual que el mouseenter/mouseleave delegado de jQuery: mouseover/mouseout + comprobar
	// que el ratón entra/sale de verdad del elemento (no solo pasa a un hijo, p. ej. el .txt)
	document.addEventListener('mouseover', (e) => {
		const el = e.target instanceof Element && e.target.closest(HOVER);
		if (!el || el.contains(e.relatedTarget)) return;
		if (el.matches('[disabled]')) {
			el.classList.remove('hover');
			if (cursor) cursor.classList.remove('hover');
		} else {
			el.classList.add('hover');
			if (cursor) cursor.classList.add('hover');
		}
	});

	document.addEventListener('mouseout', (e) => {
		const el = e.target instanceof Element && e.target.closest(HOVER);
		if (!el || el.contains(e.relatedTarget)) return;
		el.classList.remove('hover');
		if (cursor) cursor.classList.remove('hover');
	});
}


/* 4.1 -- Cursor (de 1-EstructuraHTML, sin jQuery)
	data-cursor-txt="Texto": al pasar el ratón, #cursor muestra ese texto (.txt). data-cursor-bg="white" cambia su color.
	#cursor sigue al ratón con un poco de retraso (CURSOR_DELAY: más alto, más lento).
*/

const CURSOR_DELAY = 5;
const cursorTxt = cursor && cursor.querySelector('.cursor-txt');

if (cursor && !isMobile) {
	let x = -100, y = -100, cx = -100, cy = -100;
	document.addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; });
	(function follow() {
		requestAnimationFrame(follow);
		cx += (x - cx) / CURSOR_DELAY;
		cy += (y - cy) / CURSOR_DELAY;
		cursor.style.translate = `${cx}px ${cy}px`;
	})();

	document.addEventListener('mouseover', (e) => {
		const el = e.target instanceof Element && e.target.closest('[data-cursor-txt]');
		if (!el || el.contains(e.relatedTarget)) return;
		if (el.matches('[disabled]')) return;
		cursorTxt.textContent = el.dataset.cursorTxt;
		cursor.classList.add('txt');
		if (el.dataset.cursorBg) cursor.classList.add(`c-${el.dataset.cursorBg}`);
	});
	document.addEventListener('mouseout', (e) => {
		const el = e.target instanceof Element && e.target.closest('[data-cursor-txt]');
		if (!el || el.contains(e.relatedTarget)) return;
		cursor.classList.remove('txt');
		if (el.dataset.cursorBg) cursor.classList.remove(`c-${el.dataset.cursorBg}`);
	});
	// sin el ratón (sale de la ventana, se pulsa o se hace scroll) el texto se esconde
	document.addEventListener('mouseleave', () => cursor.classList.remove('txt'));
}



/* 5 -- Popup (de 1-EstructuraHTML, sin jQuery)
	Un <a> o <button> con data-popup="nombre" abre / cierra el contenido con el mismo data-popup
	(un .popup o cualquier otro elemento, p. ej. la sección about).
	Se activan (.active) todos los elementos con ese data-popup, y <html> recibe .popup-active.
	Al abrir, dentro del contenido:
		data-view="window"  se abre (recorte de la caja)
		data-view="box"     entran uno detrás de otro (también las líneas de data-view-lines)
	Solo hay un contenido abierto a la vez. Esc lo cierra.
*/

const POPUP_START = 0.4;  // s: las líneas empiezan cuando la ventana ya se está abriendo
const POPUP_STEP = 0.05;  // s: retraso entre línea y línea

const isTrigger = (el) => el.matches('a, button');
const headerName = document.querySelector('.header-name');
// nombre pequeño del header: en size-s sale en todas las secciones; en escritorio solo en estas (en el resto se ve bien el grande)
const HEADER_NAME_POPUPS = ['work', 'play'];
function updateHeaderName() {
	if (!headerName) return;
	// en escritorio, durante la pausa entre dos secciones se ve el nombre grande y no este
	headerName.classList.toggle('view', isSmall() ? activePopups().length > 0 : openPopups().some((n) => HEADER_NAME_POPUPS.includes(n)));
}
window.addEventListener('resize', updateHeaderName);

// nombres de los contenidos abiertos
const openPopups = () => [...new Set([...document.querySelectorAll('[data-popup].active')]
	.filter((el) => !isTrigger(el))
	.map((el) => el.dataset.popup))];
// y la sección que está esperando a que salga la anterior (ver SWITCH)
const activePopups = () => (pendingPopup ? [...openPopups(), pendingPopup] : openPopups());

// lo que está dentro de un [data-view-own] lo anima su propio JS (p. ej. el proyecto de works)
const ownView = (node) => !node.closest('[data-view-own]');

// comportamiento extra de un popup (ver 7):
//   beforeClose()  devuelve true si se encarga él del cierre (p. ej. cierra antes el proyecto abierto)
//   beforeOpen()   justo antes de abrirse (antes de que empiecen las transiciones)
//   toggle(open, next)   al abrirse o cerrarse (next: la sección que se va a abrir en su lugar)
const popupHooks = {};

function playContent(el, open) {
	// media con data-src: se descarga la primera vez que se abre (p. ej. el vídeo del about)
	if (open) el.querySelectorAll('[data-src]').forEach((media) => {
		if (media.closest('[data-view-own]') || media.matches('.unit-media-video')) return;   // los de Work: videoGroup (2.3)
		media.src = media.dataset.src;
		media.removeAttribute('data-src');
	});
	el.querySelectorAll('[data-view="window"]').forEach((win) => win.classList.toggle('view', open));
	[...el.querySelectorAll('[data-view="box"]')].filter(ownView).forEach((box, i) => {
		box.style.setProperty('--view-delay', open ? `${POPUP_START + i * POPUP_STEP}s` : '0s');
		box.classList.toggle('view', open);
	});
}

/*	De Work a otra sección (y al revés): sale la que está abierta, se ve un momento el "Sara Urbina" del fondo y entra la otra.
	Mientras tanto la nueva ya está elegida en el menú y en la url (pendingPopup).
*/
const SWITCH = {
	out: 0.8,        // s: lo que tarda en salir la sección
	outPlay: 1.8,    // s: al salir de Play, lo que tarda en volver a formarse el nombre (su entrada dura PLAY_BACK)
	hold: 0.3,       // s: lo que se queda solo el nombre
};
const PLAY_BACK = 1.6;
let pendingPopup = '';
let pendingTimer;
let pendingUntil = 0;

const markTriggers = (name, on) => document.querySelectorAll(`[data-popup="${CSS.escape(name)}"]`)
	.forEach((el) => isTrigger(el) && el.classList.toggle('active', on));

function cancelPending() {
	clearTimeout(pendingTimer);
	if (pendingPopup) markTriggers(pendingPopup, false);
	pendingPopup = '';
}

// deja la sección name en espera; devuelve false si se puede abrir ya
function waitForSwitch(name) {
	const prev = openPopups().filter((n) => n !== name);
	let wait = pendingPopup ? (pendingUntil - performance.now()) / 1000 : 0;
	cancelPending();
	prev.forEach((n) => togglePopup(n, false, true, name));
	if (prev.length && (name === 'work' || prev.includes('work'))) wait = (prev.includes('play') ? SWITCH.outPlay : SWITCH.out) + SWITCH.hold;
	if (wait <= 0) return false;
	pendingPopup = name;
	pendingUntil = performance.now() + wait * 1000;
	markTriggers(name, true);
	pendingTimer = setTimeout(() => {
		pendingPopup = '';
		togglePopup(name, true);
	}, wait * 1000);
	return true;
}

// open: true abre, false cierra, sin valor alterna
// force: cierra sin preguntar a beforeClose (al abrir otro popup)
// switching: nombre de la sección que se abre en su lugar (<html> no pierde .popup-active: ver el fundido de .box-text en boxes.css)
function togglePopup(name, open, force, switching) {
	const els = [...document.querySelectorAll(`[data-popup="${CSS.escape(name)}"]`)];
	const hooks = popupHooks[name] || {};
	if (open === undefined) open = !activePopups().includes(name);
	if (open && pendingPopup === name) return;
	const waiting = !open && pendingPopup === name;   // se cierra antes de haber entrado
	if (!open && !waiting && !force && hooks.beforeClose && hooks.beforeClose()) return;
	if (waiting) cancelPending();
	const later = open && waitForSwitch(name);
	if (!later && !waiting) {
		if (open && hooks.beforeOpen) hooks.beforeOpen();
		els.forEach((el) => {
			el.classList.toggle('active', open);
			if (!isTrigger(el)) playContent(el, open);
		});
		if (hooks.toggle) hooks.toggle(open, switching);
	}
	if (!switching) document.documentElement.classList.toggle('popup-active', open);
	// en una sección sale el nombre pequeño del header (ver HEADER_NAME_POPUPS)
	updateHeaderName();
	// con un popup abierto, el botón del menú (size-s) sirve para cerrarlo (ver 5.1)
	if (inksToggle) inksToggle.setAttribute('aria-label', open ? 'Close' : 'Menú');
	// si lo abrió una tinta del menú móvil, el menú vuelve a su forma de botón (ver 5.1)
	if (!open) menuPopupClosed();
	// la url es la de la sección abierta (ver 5.2)
	if (!switching) updateRoute();
}

// about y contact: en size-s llevan capa con blur (boxes.css); abiertas, el halftone de detrás deja de dibujar
// sus vídeos solo se mueven con la sección abierta
// En size-s el nombre del header se despliega al abrir y se pliega al cerrar: la sección usa siempre el alto del header
// con el nombre desplegado, para que el contenido (la foto) no se mueva mientras tanto
['about', 'contact'].forEach((name) => {
	let cover;
	const section = document.querySelector(`.box-text[data-popup="${name}"]`);
	const holdHeader = () => {
		if (!section || !header || !headerName) return;
		if (!isSmall()) return section.style.removeProperty('--h-header');
		const full = header.offsetHeight - headerName.offsetHeight + headerName.firstElementChild.scrollHeight;
		section.style.setProperty('--h-header', `${full}px`);
	};
	window.addEventListener('resize', holdHeader);
	popupHooks[name] = {
		toggle(open) {
			clearTimeout(cover);
			if (open) holdHeader();
			if (open && isSmall()) cover = setTimeout(() => coverHalftone(name, true), 800);
			else coverHalftone(name, false);
			document.querySelectorAll(`.box-text[data-popup="${name}"] video`).forEach((video) => {
				if (open) playVideo(video);
				else pauseVideo(video);
			});
		},
	};
});

document.addEventListener('click', (e) => {
	const btn = e.target instanceof Element && e.target.closest('a[data-popup], button[data-popup]');
	if (!btn) return;
	if (e.metaKey || e.ctrlKey || e.shiftKey) return;   // abrir en otra pestaña
	e.preventDefault();
	// la tinta (o el enlace) de una sección la cierra entera (force: p. ej. Work cierra también el proyecto abierto)
	togglePopup(btn.dataset.popup, undefined, true);
});

document.addEventListener('keydown', (e) => {
	if (e.key !== 'Escape') return;
	activePopups().forEach((name) => togglePopup(name, false));
});

// header-logo: vuelve a la home, cierra todo (también un proyecto abierto, sin pasar por beforeClose)
document.querySelector('.header-logo')?.addEventListener('click', (e) => {
	if (e.metaKey || e.ctrlKey || e.shiftKey) return;
	e.preventDefault();
	activePopups().forEach((name) => togglePopup(name, false, true));
	setInksMenu(false);
});


/* 5.1 -- Menú de tintas (size-s)
	El botón (las 4 tintas apiladas) despliega las tintas hacia abajo, en columna (.open en .header-inks).
	Se cierra al elegir una tinta, al tocar fuera o con Esc. En escritorio el botón no se ve.
	Si hay un popup abierto (p. ej. about), el botón no abre el menú: cierra el popup.
	Apertura en 2 pasos (clases en .header-inks, ver CSS): is-col -> is-labels.
	El cierre es el mismo camino al revés.
	Al elegir una tinta que abre un popup (p. ej. About): se van los demás textos y las tintas se
	solapan en la esquina superior derecha con la elegida delante y su texto (is-pick). Otro clic en ella
	cierra el popup (como en escritorio) y el menú vuelve a su forma de botón.
*/

const inksToggle = document.querySelector('.header-inks-toggle');

// duración de cada paso en segundos (deben cuadrar con las transiciones del CSS)
const MENU_TIMES = {
	col: 0.5,      // se despliegan (y se vuelven a apilar): .5s (el escalonado se solapa con los textos)
	labels: 0.5,   // los textos se van uno por uno: .4s + el escalonado (3 * .04s)
};

let menuOpen = false;
let menuPicked = null;   // tinta elegida que tiene su popup abierto
let menuTimers = [];
const menuStep = (seconds, fn) => menuTimers.push(setTimeout(fn, seconds * 1000));
const menuClear = () => {
	menuTimers.forEach(clearTimeout);
	menuTimers = [];
};
// pone solo estas clases de estado en .header-inks
const menuState = (...classes) => {
	inks.classList.remove('is-col', 'is-labels', 'is-pick', 'is-stack');
	inks.classList.add(...classes);
	// el botón de idioma, a la izquierda del menú, deja sitio al texto de la tinta que tiene al lado
	const ink = classes.includes('is-pick') ? menuPicked : classes.includes('is-labels') && inks.querySelector('.ink');
	const txt = ink && ink.querySelector('.txt');
	inks.parentElement.style.setProperty('--lang-shift', txt ? `calc(${txt.scrollWidth}px + var(--unit-2))` : '0px');
};
onLang.push(() => inks && menuState(...['is-col', 'is-labels', 'is-pick', 'is-stack'].filter((c) => inks.classList.contains(c))));

// vuelta al botón: se apilan y, al terminar, queda en forma de botón
function menuToButton(wait) {
	menuStep(wait, () => menuState());
	menuStep(wait + MENU_TIMES.col, () => {
		inks.classList.remove('open');
		if (menuPicked) menuPicked.classList.remove('selected');
		menuPicked = null;
	});
}

// se elige una tinta con popup: se van los demás textos y se apilan con ella delante
function pickInk(ink) {
	menuClear();
	menuOpen = false;
	menuPicked = ink;
	inksToggle.setAttribute('aria-expanded', false);
	ink.classList.add('selected');
	menuState('is-col', 'is-pick');                               // los demás textos se van
	menuStep(MENU_TIMES.labels, () => menuState('is-pick'));      // se solapan arriba a la derecha
}

// el popup de la tinta elegida se ha cerrado (otro clic en ella, Esc...): de vuelta al botón
function menuPopupClosed() {
	if (!menuPicked) return;
	menuClear();
	menuState('is-stack');               // 1. se va su texto (las tintas siguen solapadas)
	menuToButton(MENU_TIMES.labels);     // 2. después vuelven a su posición en el botón
}

function setInksMenu(open) {
	if (!inks || !inksToggle || open === menuOpen) return;
	menuOpen = open;
	menuClear();
	inksToggle.setAttribute('aria-expanded', open);

	if (open) {
		inks.classList.add('open');
		menuState('is-col');                                                  // 1. se despliegan
		menuStep(MENU_TIMES.col * 0.6, () => menuState('is-col', 'is-labels')); // 2. textos
	} else {
		// si aún no habían salido los textos, se apilan directamente
		const wait = inks.classList.contains('is-labels') ? MENU_TIMES.labels : 0;
		if (wait) menuState('is-col');      // 1. se van los textos
		menuToButton(wait);                 // 2. se apilan
	}
}

if (inksToggle) {
	inksToggle.addEventListener('click', () => {
		// con un popup abierto, el botón funciona como "cerrar"
		const popups = activePopups();
		if (popups.length && !menuOpen) return popups.forEach((name) => togglePopup(name, false, true));
		setInksMenu(!menuOpen);
	});
	document.addEventListener('click', (e) => {
		if (!menuOpen) return;
		const ink = e.target.closest('.ink');
		// una tinta que ha abierto su popup se queda delante (el popup ya se abrió en la sección 5)
		if (ink && ink.matches('[data-popup].active')) return pickInk(ink);
		// otra tinta (o tocar fuera): se cierra
		if (ink || !inks.contains(e.target)) setInksMenu(false);
	});
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') setInksMenu(false);
	});
}


/* 5.2 -- Urls de las secciones y los proyectos
	Cada tinta es un enlace a su sección: /about, /work, /contact, /play (la home es /), y cada proyecto tiene la suya:
	/work/<slug>. En inglés, lo mismo detrás de /en. Abrir o cerrar algo cambia la url, y con atrás / adelante del navegador
	se abre o se cierra lo que toque. Al entrar por una de esas urls, se abre cuando termina el loader.
	Una sección nueva hay que añadirla en SECTIONS (js/i18n.js y .github/paginas.rb).
*/

let wantedProject = '';        // slug del proyecto que tiene que estar abierto en Work ('' = ninguno)
let syncProject = () => {};    // abre o cierra el proyecto para que sea ese (ver 7)
let routed = false;            // ya se ha abierto lo que decía la url al entrar

// la url (y el título) de lo que está abierto
// replace: sin añadir un paso al historial
function updateRoute(replace) {
	const state = routed ? { section: activePopups()[0] || '', project: wantedProject } : parsePath(location.pathname);
	const path = buildPath({ ...state, lang });
	const project = state.section === 'work' && projects.find((p) => p.slug === state.project);
	document.title = project ? `${tr(project.title, lang)} — Sara Urbina` : state.section ? `${t(`nav.${state.section}`)} — Sara Urbina` : t('site.title');
	if (langBtn) langBtn.href = buildPath({ ...state, lang: LANGS.find((l) => l !== lang) });
	if (location.pathname.replace(/(.)\/$/, '$1') !== path) history[replace ? 'replaceState' : 'pushState'](null, '', path);
}

// abre (o cierra) lo que diga la url
function applyRoute() {
	const route = parsePath(location.pathname);
	const name = route.section;
	const project = projects.some((p) => p.slug === route.project) ? route.project : '';
	setLang(route.lang);
	setInksMenu(false);
	if (!name) {
		activePopups().forEach((n) => togglePopup(n, false, true));
		routed = true;
		return updateRoute(true);
	}
	wantedProject = project;
	if (!activePopups().includes(name)) togglePopup(name, true);
	else syncProject();
	routed = true;
	updateRoute(true);
	// en size-s, la tinta queda delante con su texto, como si se hubiera elegido en el menú
	const ink = inks && inks.querySelector(`.ink[data-popup="${name}"]`);
	if (!ink || !inksToggle || !isSmall()) return;
	inks.querySelectorAll('.ink.selected').forEach((el) => el.classList.remove('selected'));
	inks.classList.add('open');
	pickInk(ink);
}

window.addEventListener('popstate', applyRoute);
// si durante el loader ya se ha elegido otra sección, la url es la suya
intro.then(applyRoute);


/* 6 -- Enlaces vacíos
	Un <a href="#"> no navega (ni sube al principio de la página ni añade # a la url).
*/

document.addEventListener('click', (e) => {
	const link = e.target instanceof Element && e.target.closest('a[href="#"]');
	if (link) e.preventDefault();
});


/* 7 -- Works: slider (marquee) + proyecto (data-popup="work")
	Los proyectos están en content.json (se editan en /admin). Con ellos se crean:
		- el slider: las imágenes de todos los proyectos, mezcladas (una de cada uno, por turnos)
		- la vista de proyecto: info + masonry con todas sus imágenes, en el orden de content.json (el del gestor)
	Abrir un proyecto (clic en una imagen del slider):
		1. el slider se para en seco
		2. todas sus imágenes hacen fundido (.is-project) y entra la capa blanca con blur
		3. entra el proyecto: la info (línea a línea) y las imágenes del masonry una detrás de otra
	Un proyecto tiene su url (/work/<slug>): abrirlo o cerrarlo es cambiar wantedProject y llamar a syncProject (ver 5.2).
	Al pasar el ratón por una imagen del slider salen el nombre del proyecto y sus etiquetas (js/hover-tags.js).
	Cerrar (X, Esc, tinta Work o, en size-s, el botón del menú): el mismo camino al revés;
	sale el proyecto, vuelven las imágenes del slider y este sigue moviéndose.
	Con un proyecto abierto, cerrar el popup "work" solo cierra el proyecto (popupHooks.work.beforeClose).
*/

const works = document.querySelector('.box-works');

if (works) {
	const WORKS_TIMES = {
		fade: 0.6,     // s: al abrir, el slider hace fundido antes de que entre el proyecto
		out: 0.7,      // s: al cerrar, lo que tarda en salir el proyecto (info y grid) antes de que vuelva el slider
		clear: 1,      // s: después, lo que tarda en irse la capa con blur; entonces se vacía el proyecto
	};

	const track = works.querySelector('[data-works-slider]');
	const slider = works.querySelector('.works-slider');
	const scroller = works.querySelector('.works-scroll');
	const grid = works.querySelector('[data-works-grid]');
	const info = works.querySelector('[data-works-info]');
	const IMG_BASE = 'img/projects-web/';
	const isVideo = (src) => /\.(mp4|webm|mov)$/i.test(src);

	// normaliza los datos: cada media como { src, wide, slider, alt } + sus versiones ligeras (web.json):
	//   small   foto pequeña (en un vídeo, su primer fotograma): slider, móvil y mientras carga la grande
	//   url     foto grande o vídeo ligero. Sin versiones ligeras se usa el archivo original
	const list = projects.map((p) => ({
		...p,
		media: p.media.map((m) => {
			const item = typeof m === 'string' ? { src: m } : { ...m };
			const folder = `${IMG_BASE}${p.folder}/`;
			const web = light[`${p.folder}/${item.src}`] || {};
			const video = isVideo(item.src);
			item.url = folder + ((video ? web.v : web.l) || item.src);
			item.small = web.s ? folder + web.s : (video ? '' : item.url);
			item.widths = web.sw && web.sw < web.w ? [web.sw, web.w] : null;
			item.ratio = web.w ? web.w / web.h : 0;
			item.alt = item.alt || tr(p.title, 'es');
			return item;
		}),
	}));

	// vídeo: encima de su primer fotograma; se descarga cuando va a verse (videoGroup)
	const videoTag = (item) => `<video class="unit-media-video" data-src="${item.url}" playsinline muted loop preload="auto" disablepictureinpicture></video>`;

	// imagen del slider: data-src, no se descarga hasta loadSlides
	const slideTag = (item) => (item.small ? `<img data-src="${item.small}" alt="${item.alt}" decoding="async" draggable="false">` : '')
		+ (isVideo(item.url) ? videoTag(item) : '');

	// imagen del proyecto: la pequeña (que casi siempre ya está descargada) debajo y la grande encima.
	// En móvil el navegador se queda con la pequeña (sizes)
	function cellTag(item) {
		if (isVideo(item.url)) return (item.small ? `<img src="${item.small}" alt="${item.alt}" decoding="async">` : '') + videoTag(item);
		const srcset = item.widths ? ` srcset="${item.small} ${item.widths[0]}w, ${item.url} ${item.widths[1]}w" sizes="(max-width: 720px) 80vw, ${item.wide ? '66vw' : '34vw'}"` : '';
		return `<img${srcset} src="${item.url}" alt="${item.alt}" decoding="async">`;
	}

	// slider: una imagen de cada proyecto por turnos (p1, p2, p3, p1, p2...)
	const slides = [];
	const pools = list.map((p) => p.media.map((m, i) => ({ p, i })).filter(({ p: proj, i }) => proj.media[i].slider !== false));
	for (let round = 0; pools.some((pool) => pool[round]); round++) {
		pools.forEach((pool) => pool[round] && slides.push(pool[round]));
	}
	track.innerHTML = slides.map(({ p, i }) => `
		<a href="/work/${p.slug}" draggable="false" class="unit-marquee-item works-item col3-12 col5-12-m col10-12-s p-h" data-project="${p.slug}" data-media="${i}">
			<span class="unit-media">${slideTag(p.media[i])}</span>
		</a>`).join('');

	const marquee = new Marquee(slider);
	const slideVideos = videoGroup(track, slider);
	const gridVideos = videoGroup(grid);
	slideVideos.refresh();

	// nombre y etiquetas del proyecto junto al ratón (en táctil no salen)
	const bySlug = (slug) => list.find((p) => p.slug === slug);
	const hoverTags = new HoverTags(slider, '.works-item', (item) => {
		const project = bySlug(item.dataset.project);
		return project && { id: `${lang}/${project.slug}`, title: tr(project.title, lang), tags: (project.tags || []).map((id) => tagName(content, id, lang)) };
	});

	function labelSlides() {
		track.querySelectorAll('.works-item').forEach((el) => {
			const project = bySlug(el.dataset.project);
			el.href = buildPath({ lang, section: 'work', project: project.slug });
			el.setAttribute('aria-label', tr(project.title, lang));
		});
	}
	labelSlides();

	// las imágenes del slider se descargan ya, mientras se ve la home, en el orden en que van a salir
	// y de PRELOAD en PRELOAD (sin prisa, para no estorbar a la entrada). Al abrir Work se piden todas las que falten
	const PRELOAD = 3;
	const waiting = new Map();   // url -> sus <img> (el original y los clones)
	track.querySelectorAll('img[data-src]').forEach((img) => {
		const { src } = img.dataset;
		waiting.set(src, [...(waiting.get(src) || []), img]);
	});
	function loadNext() {
		const [next] = waiting;
		if (!next) return;
		const [src, imgs] = next;
		waiting.delete(src);
		['load', 'error'].forEach((type) => imgs[0].addEventListener(type, loadNext, { once: true }));
		imgs.forEach((img) => {
			img.src = src;
			img.removeAttribute('data-src');
		});
	}
	const loadSlides = () => { while (waiting.size) loadNext(); };
	for (let i = 0; i < PRELOAD; i++) loadNext();

	// orden de entrada del slider (--i): por su posición en pantalla
	function staggerSlides() {
		const box = slider.getBoundingClientRect();
		const visible = [...track.children]
			.map((el) => ({ el, left: el.getBoundingClientRect().left }))
			.sort((a, b) => a.left - b.left);
		let n = 0;
		visible.forEach(({ el, left }) => {
			const onScreen = left < box.right && left > box.left - el.offsetWidth;
			el.style.setProperty('--i', onScreen ? n++ : 0);
		});
	}

	/* -- Proyecto */

	let current = null;   // { project, cells }
	let busy = false;     // se está abriendo o cerrando: lo que se pida mientras tanto se hace al terminar (syncProject)
	let timers = [];
	const later = (seconds, fn) => timers.push(setTimeout(fn, seconds * 1000));
	const clearLater = () => { timers.forEach(clearTimeout); timers = []; };

	// proporción (ancho / alto) de una imagen o vídeo; 0 si aún no se sabe
	const ratioOf = (media) => {
		if (!media) return 0;
		if (media.tagName === 'VIDEO') return media.videoWidth ? media.videoWidth / media.videoHeight : 0;
		return media.naturalWidth ? media.naturalWidth / media.naturalHeight : 0;
	};

	// masonry: 2 columnas (1 en size-s), el cálculo está en js/grid.js (lo comparte con el gestor)
	function layoutGrid() {
		if (!current) return;
		const style = getComputedStyle(grid);
		const cols = parseInt(style.getPropertyValue('--cols'), 10) || 2;
		const gap = parseFloat(style.columnGap) || 0;
		// en móvil, el orden puede ser otro (mediaS)
		const cells = cols < 2 ? orderForMobile(current.cells, current.project.mediaS) : current.cells;
		const { boxes, height } = layoutCells(cells, { cols, width: grid.clientWidth, gap });
		boxes.forEach(({ cell, left, top, width, height: h }, n) => {
			Object.assign(cell.el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${h}px` });
			cell.el.style.setProperty('--i', n);   // entran en el orden en que se ven
		});
		grid.style.height = `${height}px`;
	}

	new ResizeObserver(layoutGrid).observe(grid);

	// proporciones que ya se saben, por web.json o por las imágenes del slider (así el grid sale colocado desde el principio)
	function knownRatios(project) {
		const ratios = project.media.map((m) => m.ratio);
		track.querySelectorAll('.works-item').forEach((el) => {
			if (el.dataset.project === project.slug) ratios[+el.dataset.media] ||= ratioOf(el.querySelector('img, video'));
		});
		return ratios;
	}

	// siempre en el orden del gestor, se haya clicado la imagen que se haya clicado
	function renderProject(project) {
		const ratios = knownRatios(project);
		grid.innerHTML = project.media.map((m) => `<div class="works-cell unit-media">${cellTag(m)}</div>`).join('');
		gridVideos.refresh();
		const cells = [...grid.children].map((el, n) => {
			const item = project.media[n];
			const media = el.querySelector('img, video');
			const cell = { el, src: item.src, wide: !!item.wide, ratio: ratios[n] || ratioOf(media) };
			el.style.setProperty('--i', n);
			if (!cell.ratio) {
				media.addEventListener(media.tagName === 'VIDEO' ? 'loadedmetadata' : 'load', () => {
					cell.ratio = ratioOf(media);
					layoutGrid();
				}, { once: true });
			}
			return cell;
		});

		renderInfo(project);
		return cells;
	}

	function renderInfo(project) {
		const credits = tr(project.credits, lang) || [];
		info.innerHTML = `
			<div class="works-info-in f-col a-s j-b g-6">
				<button type="button" class="works-close txt-h3" data-view>${t('project.close')}</button>
				<div class="works-info-scroll f-g-1">
					<div class="f-col a-s g-4">
						<div class="f-col a-s g-2">
							<div data-view="box"><h2 class="txt-h2">${tr(project.title, lang)}</h2></div>
							<p class="txt-h3" data-view>${project.year}</p>
						</div>
						<div class="row f-row g-1 f-w" data-view>${project.tags.map((id) => `<div class="tag tag-box">${tagName(content, id, lang)}</div>`).join('')}</div>
						<div class="unit-txt" data-view>${paragraphs(project.description)}</div>
						${credits.length ? `<div class="works-credits unit-txt" data-view>${credits.map(([label, value]) => `<p><strong>${label}:</strong> ${value}</p>`).join('')}</div>` : ''}
					</div>
				</div>
			</div>
			`;
	}

	// al cambiar de idioma: enlaces del slider y, si hay un proyecto abierto, su info (ya colocada, sin animar)
	onLang.push(() => {
		labelSlides();
		if (!current) return;
		const shown = !!info.querySelector('[data-view].view');
		const scroll = info.querySelector('.works-info-scroll')?.scrollTop || 0;
		info.classList.add('is-resizing');
		renderInfo(current.project);
		if (shown) info.querySelectorAll('[data-view]').forEach((el) => el.classList.add('view'));
		info.querySelector('.works-info-scroll').scrollTop = scroll;
		info.offsetHeight;   // aplica los cambios sin transición
		info.classList.remove('is-resizing');
	});

	// los elementos de la info (data-view y data-view="box") entran uno detrás de otro, en su orden;
	// al salir lo hacen todos a la vez con .view-out (el box sube, data-view hace fundido)
	function playInfo(open, start = 0) {
		info.querySelectorAll('[data-view]').forEach((box, i) => {
			box.style.setProperty('--view-delay', open ? `${start + i * POPUP_STEP}s` : '0s');
			box.classList.toggle('view-out', !open);
			if (open) box.classList.add('view');
		});
	}

	// cada imagen del grid entra cuando le toca y ya está cargada (si no, entraría vacía y luego aparecería de golpe)
	function showCell(cell) {
		const media = cell.el.querySelector('img, video');
		const ready = media.tagName === 'VIDEO' || media.complete;   // un vídeo sin imagen aparece solo cuando se mueve
		const show = () => current && current.cells.includes(cell) && cell.el.classList.add('is-in');
		if (ready) return show();
		['load', 'loadeddata', 'error'].forEach((type) => media.addEventListener(type, show, { once: true }));
	}

	// abre o cierra lo que haga falta para que se vea wantedProject (si está ocupado, se mira otra vez al terminar)
	syncProject = () => {
		if (busy || !works.classList.contains('active')) return;
		const open = current ? current.project.slug : '';
		if (open === wantedProject) return;
		if (current) closeProject();   // al terminar de cerrarse se abre el otro, si lo hay
		else openProject(bySlug(wantedProject));
	};
	function wantProject(slug) {
		wantedProject = slug;
		updateRoute();
		syncProject();
	}

	function openProject(project) {
		if (!project || busy) return;
		busy = true;
		clearLater();
		hoverTags.pause(true);

		// 1. el slider se para en seco
		marquee.freeze();
		works.querySelectorAll('.works-project, .works-scroll, .works-grid-wrap, .works-info-scroll').forEach((el) => { el.scrollTop = 0; });
		current = { project, cells: renderProject(project) };
		layoutGrid();

		// 2. todas las imágenes del slider hacen fundido; entra la capa con blur
		works.classList.add('is-project');
		// con la capa con blur ya puesta (.8s, ver CSS), el halftone de detrás deja de dibujar
		later(0.8, () => coverHalftone('project', true));

		// 3. entra el proyecto: info y masonry
		later(WORKS_TIMES.fade, () => {
			if (!current) return;
			// la info puede tener (o no) textos línea a línea (data-view-lines) y cajas (data-view="box")
			info.querySelectorAll('[data-view-lines]').forEach(splitContainer);
			playInfo(true);
			current.cells.forEach(showCell);
			slideVideos.toggle(false);
			gridVideos.toggle(true);
			busy = false;
			syncProject();
		});
	}

	function closeProject() {
		if (!current || busy) return;
		busy = true;
		clearLater();

		// 1. sale el proyecto: la info y las imágenes del grid (las que aún no habían entrado no se ven)
		playInfo(false);
		current.cells.forEach((cell) => cell.el.classList.add('is-out'));

		// 2. vuelven las imágenes del slider (que sigue parado donde estaba) y se va la capa
		later(WORKS_TIMES.out, () => {
			coverHalftone('project', false);
			works.classList.remove('is-project');
			current = null;
			busy = false;
			gridVideos.toggle(false);
			slideVideos.toggle(true);
			marquee.resume();   // 3. sigue moviéndose
			hoverTags.pause(false);
			syncProject();
			// el proyecto se vacía cuando ya no se ve (si se abre otro antes, lo sustituye)
			later(WORKS_TIMES.clear, () => {
				if (current) return;
				grid.innerHTML = '';
				info.innerHTML = '';
			});
		});
	}

	// sin animación (p. ej. al abrir otro popup con un proyecto abierto)
	function resetProject() {
		clearLater();
		hoverTags.pause(false);
		coverHalftone('project', false);
		works.classList.remove('is-project');
		gridVideos.toggle(false);
		grid.innerHTML = '';
		info.innerHTML = '';
		current = null;
		busy = false;
		marquee.resume();
	}

	track.addEventListener('click', (e) => {
		const item = e.target.closest('.works-item');
		if (!item || e.metaKey || e.ctrlKey || e.shiftKey) return;   // abrir en otra pestaña
		e.preventDefault();
		if (!busy) wantProject(item.dataset.project);
	});
	info.addEventListener('click', (e) => {
		if (e.target.closest('.works-close')) wantProject('');
	});

	popupHooks.work = {
		// con un proyecto abierto, Esc (o un cierre sin force) cierra solo el proyecto y vuelve al slider;
		// la tinta Work, el botón del menú (size-s) y el logo cierran la sección entera (force)
		beforeClose() {
			if (!current) return false;
			wantProject('');
			return true;
		},
		// el orden de entrada (--i) tiene que estar puesto antes de que empiecen las transiciones
		beforeOpen() {
			loadSlides();
			staggerSlides();
		},
		toggle(open) {
			// con Work abierto el halftone se queda quieto (como imagen) para que el slider vaya fluido
			coverHalftone('works', open);
			slideVideos.toggle(open);
			if (!open) gridVideos.toggle(false);
			hoverTags.toggle(open);
			if (open) {
				marquee.play();
				if (current && busy) resetProject();   // se volvió a abrir mientras salía el proyecto
				syncProject();   // se entra directamente en un proyecto (por su url)
			} else {
				wantedProject = '';
				marquee.stop();
				if (!current) return;
				// se cierra la sección con un proyecto abierto: el proyecto sale con la sección y luego se vacía
				clearLater();
				busy = true;
				playInfo(false);
				current.cells.forEach((cell) => cell.el.classList.add('is-out'));
				later(WORKS_TIMES.out + WORKS_TIMES.clear, resetProject);
			}
		},
	};
}


/* 8 -- Play: espacio de juego (data-popup="play")
	Al entrar, el halftone de la home sale con su animación de entrada al revés (PLAY_OUT segundos)
	y, ya vacío, deja de dibujar. Después entran el lienzo y el panel (CSS, .box-play.active).
	Al salir, el halftone vuelve a entrar. El lienzo y el panel están en js/play.js (se crean al abrir Play por primera vez).
*/

const playSection = document.querySelector('.box-play');

if (playSection) {
	const PLAY_OUT = 1.6;   // s: salida del halftone
	let play = null;
	let playTimer;

	// el texto de partida cambia con el idioma, mientras no se haya escrito otro
	const playTxt = playSection.querySelector('.play-txt');
	const starts = LANGS.map((l) => uiText(content, 'play.text', l));
	starts.push(playTxt.textContent);
	function writePlay() {
		if (!starts.includes(playTxt.textContent.trim()) || playTxt.textContent === t('play.text')) return;
		playTxt.textContent = t('play.text');
		if (play) play.bitmap.queue();
	}
	onLang.push(writePlay);

	popupHooks.play = {
		beforeOpen() {
			if (!play) play = createPlay(playSection);
			writePlay();
		},
		toggle(open, next) {
			clearTimeout(playTimer);
			if (open) {
				if (play) play.open();
				halftones.forEach((h) => h.renderer && h.playOutro(PLAY_OUT));
				playTimer = setTimeout(() => coverHalftone('play', true), (PLAY_OUT + 0.2) * 1000);   // con margen para el último frame
			} else {
				coverHalftone('play', false);
				if (play) play.close();
				// si se va a Work, el nombre vuelve más deprisa: el slider espera a que esté (SWITCH)
				halftones.forEach((h) => h.renderer && h.playIntro(next === 'work' ? PLAY_BACK : undefined));
			}
		},
	};
}
