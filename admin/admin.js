/*
	Autor:
		Sara Urbina

	Gestor del contenido (/admin). Dos formas de trabajar, con los mismos archivos:
		GitHub    (github.js) los cambios se quedan en el navegador hasta pulsar Publicar; entonces van al repositorio
		          y GitHub Pages actualiza la web. Funciona en cualquier ordenador y navegador
		Carpeta   lee y escribe en la carpeta del proyecto de tu ordenador (File System Access API: Chrome o Edge)
	Archivos:
		content.json                       textos y lista de proyectos (lo lee la web: js/content.js)
		img/                               foto del about
		video/                             vídeo de contact
		img/projects-web/<folder>/         fotos de cada proyecto (se reducen a MAX_SIDE px de lado)
	En la carpeta, las fotos se copian al añadirlas; content.json solo cambia al pulsar Guardar (o Cmd/Ctrl + S).
	Quitar una foto o un proyecto no borra archivos: solo deja de usarlos.

	Idiomas: los textos traducidos son { es, en } (js/i18n.js). El selector ES / EN de arriba elige el que se ve y se edita.
	Formato de content.json (T = texto traducido)
		about     { text: T de ['párrafo', ...], photo: 'img/archivo.jpg', caption: T }
		contact   { text: T de ['párrafo', ...], email, emailLabel: T, dm: 'https://...', dmLabel: T, video: 'video/archivo.mp4', caption: T }
		projects  [{ id, slug, title: T, year, description: T de ['párrafo', ...], tags: [id de una etiqueta, ...],
		             credits: T de [['Label', 'valor'], ...] (opcional), folder, media, mediaS }]
		          slug: su dirección, /work/<slug>
		          mediaS: nombres de archivo en el orden del móvil (sin él, el mismo que en escritorio)
		tags      [{ id, es, en }] lista común de etiquetas
		ui        { clave: T } textos fijos de la web
		          media: 'archivo.jpg' o { src, wide: true, slider: false, alt }
		          wide    ocupa las 2 columnas del grid
		          slider  false = no sale en el slider (solo dentro del proyecto)

	Index:
		0 -- Utilidades
		1 -- Carpeta (elegir, recordar, leer y escribir archivos)
			1.1 -- Versiones ligeras
		2 -- Datos (normalizar, guardar)
		3 -- Navegación y vistas
		4 -- About
		5 -- Work (lista de proyectos)
		6 -- Proyecto
		7 -- Grid de fotos
		8 -- Textos fijos
		9 -- Inicio (GitHub o carpeta)
*/

import { layoutCells, orderForMobile } from '../js/grid.js';
import { LANGS, UI, isTranslated, tr, uiText, tagName, slugify } from '../js/i18n.js';
import { connect } from './github.js';

const MAX_SIDE = 2000;                       // px: lado mayor de las fotos para la web
const JPG_QUALITY = 0.88;
const PROJECTS_DIR = 'img/projects-web';


/* 0 -- Utilidades */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const isVideo = (src) => /\.(mp4|webm|mov)$/i.test(src);

// texto <-> párrafos (una línea en blanco entre párrafos)
const toParagraphs = (value) => value.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
const fromParagraphs = (list) => [].concat(list || []).join('\n\n');

// nombre limpio para archivos y carpetas: sin acentos ni espacios
function slug(text, max = 48) {
	return String(text || '')
		.normalize('NFD').replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9.]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, max);
}
function cleanName(name) {
	const dot = name.lastIndexOf('.');
	const base = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
	return `${slug(base.replace(/\./g, '-')) || 'foto'}${ext ? `.${ext}` : ''}`;
}

// aviso abajo (con botón opcional, p. ej. Deshacer)
const toastEl = $('[data-toast]');
let toastTimer;
function toast(message, { error = false, action = null, time = 3 } = {}) {
	clearTimeout(toastTimer);
	toastEl.textContent = message;
	toastEl.classList.toggle('is-error', error);
	if (action) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.textContent = action.label;
		btn.addEventListener('click', () => { action.fn(); toastEl.classList.remove('is-in'); });
		toastEl.append(btn);
	}
	toastEl.classList.add('is-in');
	toastTimer = setTimeout(() => toastEl.classList.remove('is-in'), (action ? time + 3 : time) * 1000);
}

// reordenar arrastrando (listas y categorías): al soltar llama a onEnd con el nuevo orden de índices
function sortable(list, selector, axis, onEnd) {
	let dragged = null;
	list.addEventListener('dragstart', (e) => {
		const item = e.target.closest(selector);
		if (!item) return;
		dragged = item;
		item.classList.add('is-drag');
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('text/plain', '');
	});
	list.addEventListener('dragover', (e) => {
		if (!dragged) return;
		e.preventDefault();
		const over = e.target.closest(selector);
		if (!over || over === dragged) return;
		const r = over.getBoundingClientRect();
		const after = axis === 'x' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
		over.parentNode.insertBefore(dragged, after ? over.nextSibling : over);
	});
	list.addEventListener('drop', (e) => dragged && e.preventDefault());
	list.addEventListener('dragend', () => {
		if (!dragged) return;
		dragged.classList.remove('is-drag');
		dragged = null;
		onEnd($$(selector, list).map((el) => Number(el.dataset.index)));
	});
}
const reorder = (arr, order) => order.map((i) => arr[i]);
const changed = (order) => order.some((v, i) => v !== i);

// archivos arrastrados desde el ordenador
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
function dropZone(el, onFiles) {
	let depth = 0;
	el.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; el.classList.add('is-drop'); } });
	el.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; el.classList.remove('is-drop'); } });
	el.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
	el.addEventListener('drop', (e) => {
		if (!hasFiles(e)) return;
		e.preventDefault();
		depth = 0;
		el.classList.remove('is-drop');
		onFiles(e.dataTransfer.files);
	});
}
// soltar un archivo fuera de una zona no abre la imagen en la pestaña
window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
window.addEventListener('drop', (e) => hasFiles(e) && e.preventDefault());


/* 1 -- Carpeta (elegir, recordar, leer y escribir archivos)
	La carpeta elegida se recuerda en IndexedDB; al volver, el navegador pide permiso con un clic.
*/

let root = null;     // carpeta del proyecto: FileSystemDirectoryHandle, o store.root de github.js
let github = null;   // store de github.js, si se trabaja con GitHub

function kv() {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open('portfolio-admin', 1);
		req.onupgradeneeded = () => req.result.createObjectStore('kv');
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}
async function kvGet(key) {
	try {
		const db = await kv();
		return await new Promise((resolve) => {
			const req = db.transaction('kv').objectStore('kv').get(key);
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(undefined);
		});
	} catch { return undefined; }
}
async function kvSet(key, value) {
	try {
		const db = await kv();
		await new Promise((resolve) => {
			const tx = db.transaction('kv', 'readwrite');
			tx.objectStore('kv').put(value, key);
			tx.oncomplete = resolve;
			tx.onerror = resolve;
		});
	} catch { /* sin recordar la carpeta: se elegirá otra vez */ }
}

async function getDir(path, create = false) {
	let dir = root;
	for (const part of path.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part, { create });
	return dir;
}
async function exists(dir, name, kind = 'file') {
	try {
		await (kind === 'file' ? dir.getFileHandle(name) : dir.getDirectoryHandle(name));
		return true;
	} catch { return false; }
}
async function writeFile(dir, name, blob) {
	const handle = await dir.getFileHandle(name, { create: true });
	const writable = await handle.createWritable();
	await writable.write(blob);
	await writable.close();
}

// url para ver un archivo de la carpeta (blob), con caché
const urls = new Map();
async function fileUrl(path) {
	if (!path) return '';
	if (urls.has(path)) return urls.get(path);
	if (github && !github.pending.has(path)) {
		const url = await remoteUrl(path);
		if (url) urls.set(path, url);
		return url;
	}
	try {
		const parts = path.split('/');
		const name = parts.pop();
		const dir = await getDir(parts.join('/'));
		const file = await (await dir.getFileHandle(name)).getFile();
		const url = URL.createObjectURL(file);
		urls.set(path, url);
		return url;
	} catch {
		return '';
	}
}

// lo mismo con GitHub: la versión ligera si la hay, de la propia web o, si aún no ha salido, del repositorio
async function remoteUrl(path) {
	const [folder, file] = path.startsWith(`${PROJECTS_DIR}/`) ? path.slice(PROJECTS_DIR.length + 1).split('/') : [];
	const light = folder && github.light[`${folder}/${file}`];
	const small = light && (isVideo(path) ? light.v : light.s);
	const target = small ? `${PROJECTS_DIR}/${folder}/${small}` : path;
	try {
		const res = await fetch(`/${target}`);
		if (res.ok && /^(image|video)\//.test(res.headers.get('content-type') || '')) return URL.createObjectURL(await res.blob());
	} catch { /* se pide a GitHub */ }
	for (const p of [target, path]) {
		try {
			if (github.files.has(p)) return URL.createObjectURL(await github.read(p));
		} catch (err) { console.warn(p, err); }
	}
	return '';
}

// nombre libre en una carpeta: foto.jpg, foto-2.jpg, foto-3.jpg...
async function uniqueName(dir, name) {
	const dot = name.lastIndexOf('.');
	const base = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : '';
	let candidate = name;
	for (let n = 2; await exists(dir, candidate); n++) candidate = `${base}-${n}${ext}`;
	return candidate;
}

// foto lista para la web: si pasa de MAX_SIDE se reduce (JPG, o PNG si era PNG); vídeos tal cual
async function prepare(file) {
	let name = cleanName(file.name);
	if (!file.type.startsWith('image/') || /gif|svg/.test(file.type)) return { blob: file, name };
	let bitmap;
	try {
		bitmap = await createImageBitmap(file);
	} catch {
		throw new Error(`${file.name}: formato no compatible (si es HEIC, expórtala como JPG)`);
	}
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	if (scale === 1 && /\.(jpe?g|png|webp)$/i.test(name)) {
		bitmap.close();
		return { blob: file, name };
	}
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const png = file.type === 'image/png';
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, png ? 'image/png' : 'image/jpeg', JPG_QUALITY));
	if (!png) name = name.replace(/\.[^.]+$/, '') + '.jpg';
	return { blob, name };
}

// ¿ya está este mismo archivo en la carpeta? (p. ej. si se han copiado antes las fotos a mano): su nombre, o ''
async function findSame(dir, file) {
	for await (const [name, handle] of dir.entries()) {
		if (handle.kind !== 'file' || name.toLowerCase() !== file.name.toLowerCase()) continue;
		const other = await handle.getFile();
		if (other.size !== file.size) return '';
		const [a, b] = (await Promise.all([other.arrayBuffer(), file.arrayBuffer()])).map((buf) => new Uint8Array(buf));
		return a.every((byte, i) => byte === b[i]) ? name : '';
	}
	return '';
}

// copia un archivo a una carpeta del proyecto y devuelve el nombre con el que se guardó
// (si ya estaba en ella y no hay que reducirlo, se usa ese, sin hacer otra copia)
async function addFile(dirPath, file) {
	const { blob, name } = await prepare(file);
	const dir = await getDir(dirPath, true);
	const same = blob === file && await findSame(dir, file);
	if (same) return same;
	const finalName = await uniqueName(dir, name);
	await writeFile(dir, finalName, blob);
	urls.set(`${dirPath}/${finalName}`, URL.createObjectURL(blob));
	return finalName;
}


/* 1.1 -- Versiones ligeras (las que usa la web: js/content.js, loadLight)
	Al añadir una foto a un proyecto se guardan también, en <folder>/web/, una pequeña (-s: slider y móvil) y una grande (-l),
	y se apuntan en img/projects-web/web.json. De un vídeo solo se puede sacar aquí su primer fotograma:
	para aligerar el vídeo hay que pasar optimizar.command (crea también lo que falte de las fotos).
*/

const LIGHT = { small: 1080, large: 2000, qs: 0.7, ql: 0.78 };   // lado corto de la pequeña, lado largo de la grande y calidad
const HEAVY_VIDEO = 4e6;                                         // bytes: a partir de aquí se avisa

function toJpg(source, w, h, scale, quality) {
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(w * scale);
	canvas.height = Math.round(h * scale);
	canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
	return new Promise((resolve) => canvas.toBlob((blob) => resolve({ blob, w: canvas.width, h: canvas.height }), 'image/jpeg', quality));
}

function firstFrame(url) {
	return new Promise((resolve, reject) => {
		const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
		video.onloadeddata = () => resolve(video);
		video.onerror = () => reject(new Error('vídeo no compatible'));
		setTimeout(() => reject(new Error('el vídeo no carga')), 10000);
		video.src = url;
	});
}

async function addLight(folder, src) {
	const dir = await getDir(`${PROJECTS_DIR}/${folder}`);
	const file = await (await dir.getFileHandle(src)).getFile();
	const base = await getDir(PROJECTS_DIR);
	const out = await getDir(`${PROJECTS_DIR}/${folder}/web`, true);
	const name = src.replaceAll('.', '-');
	const info = { size: file.size, s: `web/${name}-s.jpg` };
	if (isVideo(src)) {
		const video = await firstFrame(await fileUrl(`${PROJECTS_DIR}/${folder}/${src}`));
		const { videoWidth: w, videoHeight: h } = video;
		const small = await toJpg(video, w, h, Math.min(1, 900 / Math.min(w, h)), LIGHT.qs);
		await writeFile(out, `${name}-s.jpg`, small.blob);
		Object.assign(info, { w, h });
	} else {
		const bitmap = await createImageBitmap(file);
		const { width: w, height: h } = bitmap;
		const large = await toJpg(bitmap, w, h, Math.min(1, LIGHT.large / Math.max(w, h)), LIGHT.ql);
		const small = await toJpg(bitmap, w, h, Math.min(1, LIGHT.small / Math.min(w, h), LIGHT.large / Math.max(w, h)), LIGHT.qs);
		bitmap.close();
		await writeFile(out, `${name}-l.jpg`, large.blob);
		await writeFile(out, `${name}-s.jpg`, small.blob);
		Object.assign(info, { w: large.w, h: large.h, sw: small.w, l: `web/${name}-l.jpg` });
	}
	// si la lista existe pero no se puede leer, no se pisa
	let list = {};
	if (await exists(base, 'web.json')) list = JSON.parse(await (await (await base.getFileHandle('web.json')).getFile()).text());
	const key = `${folder}/${src}`;
	if (isVideo(src) && list[key]?.done && list[key].size === file.size) return;   // ya está optimizado
	list[key] = info;
	if (github) github.light = list;
	await writeFile(base, 'web.json', new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' }));
}


/* 2 -- Datos (normalizar, guardar) */

let data = null;
let dirty = false;
let edits = 0;           // cuenta los cambios: así se sabe si se ha editado algo mientras se publicaba
let publishing = false;
const saveBtn = $('[data-save]');
const statusEl = $('[data-status]');

// un texto en los dos idiomas (si venía en uno solo, el mismo en los dos)
const text2 = (value) => Object.fromEntries(LANGS.map((l) => [l, String((isTranslated(value) ? value[l] : value) ?? '')]));
const list2 = (value) => Object.fromEntries(LANGS.map((l) => [l, structuredClone([].concat((isTranslated(value) ? value[l] : value) ?? []))]));

function normalize(json) {
	const about = json.about || {};
	const contact = json.contact || {};
	const out = {
		...json,
		about: { ...about, text: list2(about.text), photo: about.photo || '', caption: text2(about.caption) },
		contact: {
			...contact, text: list2(contact.text), email: contact.email || '', emailLabel: text2(contact.emailLabel),
			dm: contact.dm || '', dmLabel: text2(contact.dmLabel), video: contact.video || '', caption: text2(contact.caption),
		},
		projects: (json.projects || []).map((p) => ({
			...p,
			slug: p.slug || slugify(tr(p.title, 'es')),
			title: text2(p.title),
			year: p.year || '',
			description: list2(p.description),
			tags: [...(p.tags || [])],
			credits: list2(p.credits),
			folder: p.folder || '',
			media: (p.media || []).map((m) => (typeof m === 'string' ? { src: m } : { ...m })),
		})),
		tags: (json.tags || []).map((tag) => ({ ...tag })),
	};
	// todas las etiquetas de los proyectos están en la lista común
	out.projects.forEach((p) => p.tags.forEach((id) => {
		if (!out.tags.some((tag) => tag.id === id)) out.tags.push({ id, es: id, en: id });
	}));
	out.ui = { ...json.ui };
	UI.forEach(([, texts]) => Object.keys(texts).forEach((key) => {
		out.ui[key] = Object.fromEntries(LANGS.map((l) => [l, uiText(json, key, l)]));
	}));
	return out;
}

function serialize() {
	const projects = data.projects.map(({ _fresh, _slugEdited, ...p }) => {
		const credits = Object.fromEntries(LANGS.map((l) => [l, p.credits[l].filter(([label, value]) => label.trim() || value.trim())]));
		const out = { id: p.id, slug: p.slug, title: p.title, year: p.year, description: p.description, tags: p.tags };
		if (LANGS.some((l) => credits[l].length)) out.credits = credits;
		out.folder = p.folder;
		out.media = p.media.map((m) => {
			const extra = {};
			if (m.wide) extra.wide = true;
			if (m.slider === false) extra.slider = false;
			if (m.alt) extra.alt = m.alt;
			return Object.keys(extra).length ? { src: m.src, ...extra } : m.src;
		});
		// cualquier otro dato que ya tuviera el proyecto se conserva
		Object.keys(p).forEach((key) => { if (!(key in out) && key !== 'credits' && p[key] !== undefined) out[key] = p[key]; });
		return out;
	});
	// las etiquetas que ya no usa ningún proyecto se quitan de la lista
	const used = new Set(projects.flatMap((p) => p.tags));
	const { about, contact, projects: _, tags, ...rest } = data;
	return `${JSON.stringify({ about, contact, projects, tags: tags.filter((tag) => used.has(tag.id)), ...rest }, null, '\t')}\n`;
}

function setDirty(value = true) {
	dirty = value;
	if (value) edits++;
	showMissing();
	if (publishing) return;
	saveBtn.disabled = !dirty;
	const done = github ? 'publicar' : 'guardar';
	statusEl.textContent = dirty ? `Cambios sin ${done}` : `Todo ${done.slice(0, -1)}do`;
	statusEl.classList.toggle('is-dirty', dirty);
}

async function save() {
	if (!dirty || !root) return;
	if (github) return publish();
	try {
		await writeFile(root, 'content.json', new Blob([serialize()], { type: 'application/json' }));
		data.projects.forEach((p) => { delete p._fresh; delete p._slugEdited; });
		setDirty(false);
		toast('Guardado en content.json');
	} catch (err) {
		console.error(err);
		toast('No se pudo guardar. ¿Sigue disponible la carpeta?', { error: true });
	}
}

// archivos que usa el contenido (con sus versiones ligeras): lo añadido y quitado antes de publicar no se sube
function usedFiles() {
	const used = new Set(['content.json', `${PROJECTS_DIR}/web.json`, data.about.photo, data.contact.video]);
	data.projects.forEach((p) => p.media.forEach(({ src }) => {
		const dir = `${PROJECTS_DIR}/${p.folder}`;
		const name = src.replaceAll('.', '-');
		[`${dir}/${src}`, `${dir}/web/${name}-s.jpg`, `${dir}/web/${name}-l.jpg`].forEach((path) => used.add(path));
	}));
	return used;
}

// GitHub: todos los cambios en un solo commit (cada uno es una actualización de la web)
async function publish(force = false) {
	if (publishing) return;
	const start = edits;
	const text = serialize();
	const used = usedFiles();
	publishing = true;
	saveBtn.disabled = true;
	statusEl.textContent = 'Publicando…';
	let ok = false;
	try {
		await writeFile(root, 'content.json', new Blob([text], { type: 'application/json' }));
		await github.publish({
			force,
			use: (path) => used.has(path),
			onProgress: (n, total) => { statusEl.textContent = `Publicando… ${n}/${total}`; },
		});
		data.projects.forEach((p) => { delete p._fresh; delete p._slugEdited; });
		ok = true;
	} catch (err) {
		console.error(err);
		if (err.code === 'conflict') {
			toast(`${err.message} Si publicas, se pierden esos otros cambios.`, { error: true, time: 20, action: { label: 'Publicar igualmente', fn: () => publish(true) } });
		} else {
			toast(`No se ha publicado: ${err.message}`, { error: true, time: 8 });
		}
	}
	publishing = false;
	setDirty(!ok || edits !== start);
	if (ok) waitLive(text);
}

// avisa cuando lo publicado ya está en la web
async function waitLive(text) {
	if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) return toast('Publicado en GitHub');
	toast('Publicado. La web se actualiza en un par de minutos', { time: 6 });
	for (let i = 0; i < 40; i++) {
		await new Promise((resolve) => setTimeout(resolve, 10000));
		try {
			if (await (await fetch('/content.json', { cache: 'no-store' })).text() === text) return toast('La web ya está actualizada', { time: 6 });
		} catch { /* se vuelve a mirar */ }
	}
	toast('La web aún no se ha actualizado. Mira la pestaña Actions del repositorio en GitHub', { error: true, time: 10 });
}

saveBtn.addEventListener('click', save);
window.addEventListener('keydown', (e) => {
	if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
		e.preventDefault();
		if (!github) save();
		else if (dirty) toast('Pulsa Publicar para subir los cambios');
	}
});
window.addEventListener('beforeunload', (e) => {
	if (dirty) e.preventDefault();
});


/* 3 -- Navegación y vistas */

const host = $('[data-view-host]');
const projectList = $('[data-project-list]');
let current = { name: 'about' };
let cleanup = null;   // lo que hay que soltar al salir de una vista (observers...)

/* idioma de los textos que se ven y se editan (selector ES / EN) */
let lang = LANGS.includes(sessionStorage.getItem('admin-lang')) ? sessionStorage.getItem('admin-lang') : 'es';
const otherLang = () => LANGS.find((l) => l !== lang);
const LANG_NAMES = { es: 'español', en: 'inglés' };
const langBtns = $$('[data-lang]');
const empty = (v) => (Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim());

// textos que están en un idioma y faltan en el otro: [{ lang, where }]
function missingTexts() {
	const out = [];
	const look = (value, where) => LANGS.forEach((l) => {
		if (empty(value[l]) && LANGS.some((other) => !empty(value[other]))) out.push({ lang: l, where });
	});
	['text', 'caption'].forEach((key) => look(data.about[key], 'About'));
	['text', 'emailLabel', 'dmLabel', 'caption'].forEach((key) => look(data.contact[key], 'Contact'));
	data.projects.forEach((p) => ['title', 'description', 'credits'].forEach((key) => look(p[key], tr(p.title, lang) || 'Sin título')));
	const used = new Set(data.projects.flatMap((p) => p.tags));
	data.tags.filter((tag) => used.has(tag.id)).forEach((tag) => look(tag, 'Categorías'));
	Object.values(data.ui).forEach((value) => look(value, 'Textos'));
	return out;
}
function showMissing() {
	if (!data) return;
	const missing = missingTexts();
	langBtns.forEach((btn) => {
		btn.classList.toggle('active', btn.dataset.lang === lang);
		btn.setAttribute('aria-pressed', btn.dataset.lang === lang);
		btn.classList.toggle('is-missing', missing.some((m) => m.lang === btn.dataset.lang));
	});
	const mine = missing.filter((m) => m.lang === lang);
	const where = [...new Set(mine.map((m) => m.where))];
	$('[data-lang-missing]').textContent = mine.length
		? `${mine.length === 1 ? 'Falta 1 texto' : `Faltan ${mine.length} textos`} en ${LANG_NAMES[lang]}: ${where.slice(0, 3).join(', ')}${where.length > 3 ? '…' : ''}. Mientras tanto se ve el otro idioma.` : '';
}
langBtns.forEach((btn) => btn.addEventListener('click', () => {
	if (btn.dataset.lang === lang) return;
	document.activeElement?.blur();   // lo que se estaba escribiendo se queda en su idioma
	lang = btn.dataset.lang;
	sessionStorage.setItem('admin-lang', lang);
	const { scrollTop } = host;
	go(current.name, current.index);
	host.scrollTop = scrollTop;
	showMissing();
}));

// campo de un texto traducido: lee y escribe value[idioma]. Vacío, enseña de fondo el del otro idioma
function bindText(input, value, { paragraphs = false, onInput } = {}) {
	const l = lang;
	const show = (v) => (paragraphs ? fromParagraphs(v) : v);
	input.value = show(value[l]);
	input.lang = l;
	input.placeholder = show(value[otherLang()]) || input.placeholder;
	input.addEventListener('input', () => {
		value[l] = paragraphs ? toParagraphs(input.value) : input.value;
		if (onInput) onInput();
		setDirty();
	});
}

const template = (name) => {
	const view = $(`[data-tpl="${name}"]`).content.firstElementChild.cloneNode(true);
	$$('.admin-lang', view).forEach((el) => { el.textContent = lang.toUpperCase(); });
	return view;
};

function renderNav() {
	projectList.innerHTML = '';
	data.projects.forEach((p, i) => {
		const li = document.createElement('li');
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.textContent = tr(p.title, lang) || 'Sin título';
		btn.dataset.project = i;
		btn.classList.toggle('active', current.name === 'project' && current.index === i);
		li.append(btn);
		projectList.append(li);
	});
	$$('[data-nav]').forEach((el) => {
		const name = el.dataset.nav;
		el.classList.toggle('active', current.name === name || (name === 'work' && current.name === 'project'));
	});
}

function go(name, index) {
	if (cleanup) cleanup();
	cleanup = null;
	current = { name, index };
	sessionStorage.setItem('admin-view', JSON.stringify(current));
	host.innerHTML = '';
	host.scrollTop = 0;
	const views = { about: viewAbout, contact: viewContact, work: viewWork, project: viewProject, texts: viewTexts };
	(views[name] || viewAbout)(index);
	renderNav();
}

document.addEventListener('click', (e) => {
	const nav = e.target.closest('[data-nav]');
	if (nav) return go(nav.dataset.nav);
	const project = e.target.closest('[data-project]');
	if (project) return go('project', Number(project.dataset.project));
	if (e.target.closest('[data-project-add]')) addProject();
});


/* 4 -- About */

function viewAbout() {
	const view = template('about');
	host.append(view);
	const about = data.about;

	bindText($('[data-field="about.text"]', view), about.text, { paragraphs: true });
	bindText($('[data-text="caption"]', view), about.caption);

	const photo = $('[data-about-photo]', view);
	const img = $('[data-about-photo-img]', view);
	const showPhoto = async () => {
		const url = await fileUrl(about.photo);
		if (url) img.src = url;
		else img.removeAttribute('src');
	};
	showPhoto();

	const change = async (files) => {
		const file = [...files].find((f) => f.type.startsWith('image/'));
		if (!file) return;
		try {
			const name = await addFile('img', file);
			about.photo = `img/${name}`;
			showPhoto();
			setDirty();
			toast('Foto cambiada');
		} catch (err) {
			toast(err.message, { error: true, time: 5 });
		}
	};
	$('[data-about-photo-input]', view).addEventListener('change', (e) => {
		change(e.target.files);
		e.target.value = '';
	});
	dropZone(photo, change);
}

function viewContact() {
	const view = template('contact');
	host.append(view);
	const contact = data.contact;

	bindText($('[data-field="contact.text"]', view), contact.text, { paragraphs: true });
	['emailLabel', 'dmLabel', 'caption'].forEach((key) => bindText($(`[data-text="${key}"]`, view), contact[key]));
	['email', 'dm'].forEach((key) => {
		const input = $(`[data-field="contact.${key}"]`, view);
		input.value = contact[key];
		input.addEventListener('input', () => {
			contact[key] = input.value.trim();
			setDirty();
		});
	});

	const video = $('[data-contact-video-media]', view);
	const showVideo = async () => {
		const url = await fileUrl(contact.video);
		if (url) video.src = url;
		else video.removeAttribute('src');
	};
	showVideo();

	const change = async (files) => {
		const file = [...files].find((f) => f.type.startsWith('video/'));
		if (!file) return;
		try {
			const name = await addFile('video', file);
			contact.video = `video/${name}`;
			showVideo();
			setDirty();
			toast('Vídeo cambiado');
		} catch (err) {
			toast(err.message, { error: true, time: 5 });
		}
	};
	$('[data-contact-video-input]', view).addEventListener('change', (e) => {
		change(e.target.files);
		e.target.value = '';
	});
	dropZone($('[data-contact-video]', view), change);
}


/* 5 -- Work (lista de proyectos) */

function viewWork() {
	const view = template('work');
	host.append(view);
	const list = $('[data-work-list]', view);

	data.projects.forEach((p, i) => {
		const li = document.createElement('li');
		li.className = 'admin-work-item';
		li.draggable = true;
		li.dataset.index = i;
		li.dataset.project = i;
		li.innerHTML = `
			<span class="admin-handle" aria-hidden="true">⋮⋮</span>
			<span class="admin-work-thumb"><img alt=""></span>
			<span>
				<span class="admin-work-title"></span><br>
				<span class="admin-work-meta"></span>
			</span>
			<span class="admin-work-meta"></span>`;
		$('.admin-work-title', li).textContent = tr(p.title, lang) || 'Sin título';
		const [meta, count] = $$('.admin-work-meta', li);
		meta.textContent = [p.year, p.tags.map((id) => tagName(data, id, lang)).join(', ')].filter(Boolean).join(' · ');
		count.textContent = `${p.media.length} ${p.media.length === 1 ? 'foto' : 'fotos'}`;
		const first = p.media.find((m) => !isVideo(m.src));
		const img = $('img', li);
		if (first) fileUrl(`${PROJECTS_DIR}/${p.folder}/${first.src}`).then((url) => { if (url) img.src = url; });
		else img.remove();
		list.append(li);
	});

	sortable(list, '.admin-work-item', 'y', (order) => {
		if (!changed(order)) return;
		data.projects = reorder(data.projects, order);
		setDirty();
		go('work');
	});

	// lista común de etiquetas, con su nombre en cada idioma
	const tagList = $('[data-tag-list]', view);
	data.tags.forEach((tag) => {
		const uses = data.projects.filter((p) => p.tags.includes(tag.id)).length;
		if (!uses) return;
		const li = document.createElement('li');
		li.className = 'admin-text-row';
		LANGS.forEach((l) => li.append(langInput(tag, l)));
		const count = document.createElement('span');
		count.className = 'admin-work-meta';
		count.textContent = `${uses} ${uses === 1 ? 'proyecto' : 'proyectos'}`;
		li.append(count);
		tagList.append(li);
	});
}

// un campo pequeño para un texto en un idioma concreto (listas con los dos a la vez)
function langInput(value, l) {
	const label = document.createElement('label');
	const input = document.createElement('input');
	label.className = 'admin-text-lang';
	label.dataset.l = l.toUpperCase();
	input.type = 'text';
	input.className = 'admin-input';
	input.lang = l;
	input.value = value[l] ?? '';
	input.setAttribute('aria-label', LANG_NAMES[l]);
	input.addEventListener('input', () => {
		value[l] = input.value;
		setDirty();
	});
	label.append(input);
	return label;
}

function uniqueId(base, except) {
	const ids = new Set(data.projects.filter((p) => p !== except).map((p) => p.id));
	let id = base || 'project';
	for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
	return id;
}

// dirección libre para un proyecto
function uniqueSlug(base, except) {
	const slugs = new Set(data.projects.filter((p) => p !== except).map((p) => p.slug));
	let name = base || 'proyecto';
	for (let n = 2; slugs.has(name); n++) name = `${base || 'proyecto'}-${n}`;
	return name;
}

function addProject() {
	const project = {
		id: '',
		slug: '',
		title: text2(''),
		year: String(new Date().getFullYear()),
		description: list2([]),
		tags: [],
		credits: list2([]),
		folder: '',
		media: [],
		_fresh: true,   // aún sin guardar: el id y la dirección siguen al título
	};
	project.id = uniqueId('new-project', project);
	project.slug = uniqueSlug('nuevo-proyecto', project);
	data.projects.push(project);
	setDirty();
	go('project', data.projects.length - 1);
	$('[data-field="title"]', host)?.focus();
}


/* 6 -- Proyecto */

function viewProject(index) {
	const project = data.projects[index];
	if (!project) return go('work');
	const view = template('project');
	host.append(view);

	const heading = $('[data-project-title]', view);
	const showTitle = () => { heading.textContent = tr(project.title, lang) || 'Sin título'; };
	showTitle();

	// título, dirección y año
	const address = $('[data-field="slug"]', view);
	address.value = project.slug;
	address.addEventListener('input', () => {
		const at = address.selectionStart;
		const clean = address.value.toLowerCase().replace(/[^a-z0-9-]/g, (ch) => (ch === ' ' ? '-' : slugify(ch)));
		if (clean !== address.value) {
			address.value = clean;
			address.setSelectionRange(at, at);
		}
		project._slugEdited = true;
	});
	// al salir del campo queda una dirección válida y que no tenga otro proyecto
	address.addEventListener('change', () => {
		project.slug = uniqueSlug(slugify(address.value) || slugify(tr(project.title, 'es')), project);
		address.value = project.slug;
		setDirty();
	});
	bindText($('[data-field="title"]', view), project.title, {
		onInput() {
			if (project._fresh) {
				const name = tr(project.title, 'es');
				project.id = uniqueId(slug(name) || 'new-project', project);
				if (!project._slugEdited) address.value = project.slug = uniqueSlug(slugify(name), project);
			}
			showTitle();
			renderNav();
		},
	});
	const year = $('[data-field="year"]', view);
	year.value = project.year;
	year.addEventListener('input', () => {
		project.year = year.value.trim();
		setDirty();
	});

	// descripción
	bindText($('[data-field="description"]', view), project.description, { paragraphs: true });

	mountTags(project, $('[data-tags]', view));
	mountCredits(project, view);
	const grid = mountGrid(project, view);
	cleanup = grid.destroy;

	// eliminar proyecto (los archivos se quedan en la carpeta)
	$('[data-project-delete]', view).addEventListener('click', () => {
		const name = tr(project.title, lang) || 'este proyecto';
		if (!confirm(`¿Eliminar «${name}» de la web?\nLas fotos no se borran de la carpeta.`)) return;
		const at = data.projects.indexOf(project);
		data.projects.splice(at, 1);
		setDirty();
		go('work');
		toast('Proyecto eliminado', {
			action: { label: 'Deshacer', fn: () => { data.projects.splice(at, 0, project); setDirty(); go('project', at); } },
		});
	});
}

// categorías: cajitas que se añaden con Enter o coma y se ordenan arrastrando.
// El proyecto guarda su id; el nombre en cada idioma está en la lista común (data.tags)
function tagId(name) {
	const same = (v) => String(v ?? '').toLowerCase() === name.toLowerCase();
	const found = data.tags.find((tag) => same(tag[lang]) || same(tag.id) || LANGS.some((l) => same(tag[l])));
	if (found) return found.id;
	data.tags.push({ id: name, es: '', en: '', [lang]: name });
	return name;
}

function mountTags(project, box) {
	const input = $('[data-tags-input]', box);
	const options = $('[data-tag-options]', box);
	const render = () => {
		$$('.admin-tag', box).forEach((el) => el.remove());
		// sugerencias: las que ya existen y no tiene el proyecto
		options.innerHTML = '';
		data.tags.filter((tag) => !project.tags.includes(tag.id)).forEach((tag) => options.append(new Option('', tr(tag, lang))));
		project.tags.forEach((id, i) => {
			const tag = tagName(data, id, lang);
			const el = document.createElement('span');
			el.className = 'admin-tag';
			el.draggable = true;
			el.dataset.index = i;
			el.textContent = tag;
			const remove = document.createElement('button');
			remove.type = 'button';
			remove.textContent = '×';
			remove.setAttribute('aria-label', `Quitar ${tag}`);
			remove.addEventListener('click', () => {
				project.tags.splice(i, 1);
				render();
				setDirty();
			});
			el.append(remove);
			box.insertBefore(el, input);
		});
	};
	const add = () => {
		const values = input.value.split(',').map((t) => t.trim()).filter(Boolean);
		values.map(tagId).forEach((id) => { if (!project.tags.includes(id)) project.tags.push(id); });
		input.value = '';
		if (values.length) {
			render();
			setDirty();
		}
	};
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ',') {
			e.preventDefault();
			add();
		} else if (e.key === 'Backspace' && !input.value && project.tags.length) {
			project.tags.pop();
			render();
			setDirty();
		}
	});
	input.addEventListener('blur', add);
	box.addEventListener('click', (e) => { if (e.target === box) input.focus(); });
	sortable(box, '.admin-tag', 'x', (order) => {
		if (!changed(order)) return;
		project.tags = reorder(project.tags, order);
		render();
		setDirty();
	});
	render();
}

// créditos: filas de etiqueta + valor
function mountCredits(project, view) {
	const list = $('[data-credits]', view);
	const credits = project.credits[lang];
	const other = project.credits[otherLang()];
	const copy = $('[data-credit-copy]', view);
	// si solo están en el otro idioma, se pueden copiar para traducirlos encima
	copy.textContent = `Copiar de ${LANG_NAMES[otherLang()]}`;
	copy.addEventListener('click', () => {
		credits.push(...structuredClone(other));
		render();
		setDirty();
	});
	const render = () => {
		list.innerHTML = '';
		copy.hidden = credits.length > 0 || other.length === 0;
		credits.forEach((credit, i) => {
			const row = document.createElement('div');
			row.className = 'admin-credit';
			[lang === 'es' ? 'Participantes' : 'Participants', 'Sara Urbina, ...'].forEach((placeholder, k) => {
				const input = document.createElement('input');
				input.type = 'text';
				input.className = 'admin-input';
				input.placeholder = placeholder;
				input.value = credit[k] || '';
				input.addEventListener('input', () => {
					credit[k] = input.value;
					setDirty();
				});
				row.append(input);
			});
			const remove = document.createElement('button');
			remove.type = 'button';
			remove.className = 'admin-icon-btn';
			remove.textContent = '×';
			remove.setAttribute('aria-label', 'Quitar crédito');
			remove.addEventListener('click', () => {
				credits.splice(i, 1);
				render();
				setDirty();
			});
			row.append(remove);
			list.append(row);
		});
	};
	$('[data-credit-add]', view).addEventListener('click', () => {
		credits.push(['', '']);
		render();
		setDirty();
		$$('.admin-credit input', list).at(-2)?.focus();
	});
	render();
}


/* 7 -- Grid de fotos
	Mismo cálculo que la web (js/grid.js): lo que se ve aquí es como queda en el proyecto.
	Los botones Escritorio / Móvil cambian entre 2 columnas y 1 (gridCols).
	El orden es el de project.media. El móvil usa el mismo hasta que se arrastra una foto en su vista: entonces guarda el suyo
	(project.mediaS) y ya no cambia al ordenar el de escritorio, hasta pulsar "Volver al orden de escritorio".
	Arrastrar una foto encima de otra la pone en su sitio; las demás se recolocan.
	(Si una foto ancha deja un
	hueco, adelanta otra para taparlo. Esta vista ya lo muestra así.)
*/

let gridCols = 2;   // se mantiene al cambiar de proyecto

function mountGrid(project, view) {
	const grid = $('[data-grid]', view);
	const emptyNote = $('[data-grid-empty]', view);
	const orderNote = $('[data-order]', view);
	const count = $('[data-media-count]', view);
	const scroller = host;
	const dirPath = () => `${PROJECTS_DIR}/${project.folder}`;

	let cells = [];          // en el orden de escritorio
	const nameOf = (cell) => cell.m.src;
	// las celdas en el orden de la vista en la que se está
	const viewCells = () => (gridCols === 1 ? orderForMobile(cells, project.mediaS, nameOf) : cells);
	let boxes = new Map();   // celda -> { left, top, width, height } del último layout
	let pending = null;      // pointerdown sin mover todavía
	let drag = null;         // arrastrando
	let pointer = { x: 0, y: 0 };
	let raf = 0;

	const placeholder = document.createElement('div');
	placeholder.className = 'admin-cell is-placeholder';

	const place = (el, b) => Object.assign(el.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });

	function updateCell(cell) {
		const { m, el } = cell;
		$('[data-tool="wide"]', el).classList.toggle('active', !!m.wide);
		$('[data-tool="slider"]', el).classList.toggle('active', m.slider !== false);
		$('.admin-cell-badges', el).innerHTML = m.slider === false ? '<span class="admin-cell-badge">Sin slider</span>' : '';
	}

	function makeCell(m) {
		const cell = { m, ratio: 0, el: document.createElement('div') };
		Object.defineProperty(cell, 'wide', { get: () => !!cell.m.wide });
		const { el } = cell;
		el.className = 'admin-cell';
		el.innerHTML = `
			<span class="admin-cell-num"></span>
			<span class="admin-cell-badges"></span>
			<span class="admin-cell-tools">
				<button type="button" class="admin-cell-tool" data-tool="wide" title="Ocupa las 2 columnas (en móvil, como las demás)">Ancha</button>
				<button type="button" class="admin-cell-tool" data-tool="slider" title="Sale en el slider de Work">Slider</button>
				<button type="button" class="admin-cell-tool admin-cell-delete" data-tool="delete" aria-label="Quitar foto" title="Quitar del proyecto">×</button>
			</span>`;
		const video = isVideo(m.src);
		const media = document.createElement(video ? 'video' : 'img');
		if (video) Object.assign(media, { muted: true, loop: true, autoplay: true, playsInline: true });
		else media.alt = '';
		media.draggable = false;
		const ready = () => {
			cell.ratio = video ? media.videoWidth / media.videoHeight : media.naturalWidth / media.naturalHeight;
			layout();
		};
		media.addEventListener(video ? 'loadedmetadata' : 'load', ready);
		fileUrl(`${dirPath()}/${m.src}`).then((url) => {
			if (url) media.src = url;
			else el.classList.add('is-missing');
		});
		el.prepend(media);
		updateCell(cell);
		grid.append(el);
		return cell;
	}

	function layout() {
		count.textContent = cells.length ? `(${cells.length})` : '';
		emptyNote.hidden = cells.length > 0;
		orderNote.hidden = gridCols !== 1 || cells.length < 2;
		$('[data-order-text]', orderNote).textContent = project.mediaS ? 'El móvil tiene su propio orden.' : 'Mismo orden que en escritorio. Arrastra para darle el suyo al móvil.';
		$('[data-order-reset]', orderNote).hidden = !project.mediaS;
		const width = grid.clientWidth;
		if (!width) return;
		const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
		const result = layoutCells(viewCells(), { cols: gridCols, width, gap });
		boxes = new Map();
		result.boxes.forEach((b, n) => {
			boxes.set(b.cell, b);
			$('.admin-cell-num', b.cell.el).textContent = n + 1;
			if (drag && b.cell === drag.cell) {
				place(placeholder, b);
				Object.assign(b.cell.el.style, { width: `${b.width}px`, height: `${b.height}px` });
			} else {
				place(b.cell.el, b);
			}
		});
		grid.style.height = `${result.height}px`;
	}

	const sync = () => {
		project.media = cells.map((c) => c.m);
		// el orden del móvil solo lleva fotos que siguen en el proyecto, y las nuevas al final
		if (project.mediaS) project.mediaS = orderForMobile(cells, project.mediaS, nameOf).map(nameOf);
		setDirty();
	};
	$('[data-order-reset]', orderNote).addEventListener('click', () => {
		const before = project.mediaS;
		delete project.mediaS;
		layout();
		setDirty();
		toast('El móvil vuelve a seguir el orden de escritorio', { action: { label: 'Deshacer', fn: () => { project.mediaS = before; layout(); setDirty(); } } });
	});

	/* -- arrastrar para ordenar */

	const inside = (b, x, y) => b && x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height;

	function moveDrag() {
		const g = grid.getBoundingClientRect();
		const x = pointer.x - g.left;
		const y = pointer.y - g.top;
		drag.cell.el.style.left = `${x - drag.dx}px`;
		drag.cell.el.style.top = `${y - drag.dy}px`;
		if (inside(boxes.get(drag.cell), x, y)) return;
		for (const [cell, b] of boxes) {
			if (cell === drag.cell || !inside(b, x, y)) continue;
			const list = [...viewCells()];
			const from = list.indexOf(drag.cell);
			const to = list.indexOf(cell);
			list.splice(from, 1);
			list.splice(to, 0, drag.cell);
			if (gridCols === 1) project.mediaS = list.map(nameOf);
			else cells = list;
			drag.moved = true;
			layout();
			break;
		}
	}

	// cerca del borde de la vista, hace scroll solo
	function tick() {
		if (!drag) return;
		const r = scroller.getBoundingClientRect();
		const edge = 80;
		let speed = 0;
		if (pointer.y < r.top + edge) speed = -Math.ceil((r.top + edge - pointer.y) / 6);
		else if (pointer.y > r.bottom - edge) speed = Math.ceil((pointer.y - (r.bottom - edge)) / 6);
		if (speed) {
			scroller.scrollTop += speed;
			moveDrag();
		}
		raf = requestAnimationFrame(tick);
	}

	function endDrag() {
		if (drag) {
			cancelAnimationFrame(raf);
			drag.cell.el.classList.remove('is-drag');
			grid.classList.remove('is-dragging');
			placeholder.remove();
			const { moved } = drag;
			drag = null;
			layout();
			if (moved) sync();
		}
		pending = null;
	}

	grid.addEventListener('pointerdown', (e) => {
		if (e.button !== 0 || e.target.closest('button')) return;
		const el = e.target.closest('.admin-cell');
		const cell = el && cells.find((c) => c.el === el);
		if (!cell) return;
		e.preventDefault();
		const r = el.getBoundingClientRect();
		pending = { cell, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
		el.setPointerCapture(e.pointerId);
	});
	grid.addEventListener('pointermove', (e) => {
		if (!pending) return;
		pointer = { x: e.clientX, y: e.clientY };
		if (!drag) {
			if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < 5) return;
			drag = pending;
			drag.cell.el.classList.add('is-drag');
			grid.classList.add('is-dragging');
			grid.append(placeholder);
			layout();
			raf = requestAnimationFrame(tick);
		}
		moveDrag();
	});
	['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => grid.addEventListener(type, endDrag));

	/* -- botones de cada foto */

	grid.addEventListener('click', (e) => {
		const btn = e.target.closest('[data-tool]');
		if (!btn) return;
		const cell = cells.find((c) => c.el.contains(btn));
		const { m } = cell;
		if (btn.dataset.tool === 'wide') {
			if (m.wide) delete m.wide;
			else m.wide = true;
		} else if (btn.dataset.tool === 'slider') {
			if (m.slider === false) delete m.slider;
			else m.slider = false;
		} else if (btn.dataset.tool === 'delete') {
			const at = cells.indexOf(cell);
			const mobile = project.mediaS;
			cells.splice(at, 1);
			cell.el.remove();
			layout();
			sync();
			toast('Foto quitada del proyecto', {
				action: { label: 'Deshacer', fn: () => { cells.splice(at, 0, cell); grid.append(cell.el); if (mobile) project.mediaS = mobile; layout(); sync(); } },
			});
			return;
		}
		updateCell(cell);
		layout();
		sync();
	});

	/* -- añadir fotos (botón o soltando archivos) */

	async function addFiles(fileList) {
		const files = [...fileList].filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'));
		if (!files.length) return;
		if (!project.folder) {
			// carpeta nueva con el nombre del proyecto
			const base = slug(tr(project.title, 'es')) || project.id;
			const dir = await getDir(PROJECTS_DIR, true);
			let folder = base;
			for (let n = 2; await exists(dir, folder, 'dir'); n++) folder = `${base}-${n}`;
			project.folder = folder;
		}
		toast(`Añadiendo ${files.length} ${files.length === 1 ? 'archivo' : 'archivos'}…`, { time: 30 });
		let added = 0;
		let heavy = 0;
		const errors = [];
		for (const file of files) {
			try {
				const src = await addFile(dirPath(), file);
				const m = { src };
				cells.push(makeCell(m));
				added++;
				if (isVideo(src) && file.size > HEAVY_VIDEO) heavy++;
				// sin versión ligera la foto también funciona (la web usa la original)
				await addLight(project.folder, src).catch((err) => console.warn('Sin versión ligera:', src, err));
			} catch (err) {
				console.error(err);
				errors.push(err.message || `No se pudo añadir ${file.name}`);
			}
		}
		layout();
		if (added) sync();
		const done = added ? `${added} ${added === 1 ? 'foto añadida' : 'fotos añadidas'}` : '';
		if (errors.length) toast([done, `${errors.length} con error: ${errors[0]}`].filter(Boolean).join('. '), { error: true, time: 8 });
		else if (heavy) toast(`${done}. Hay vídeos que pesan mucho: antes de publicar, doble clic en admin/optimizar.command`, { time: 10 });
		else toast(done);
	}
	$('[data-media-input]', view).addEventListener('change', (e) => {
		addFiles(e.target.files);
		e.target.value = '';
	});
	dropZone($('.admin-col-grid', view), addFiles);

	cells = project.media.map(makeCell);
	// vista: escritorio (2 columnas) o móvil (1)
	const viewBtns = $$('[data-grid-cols]', view);
	const setCols = (cols) => {
		gridCols = cols;
		viewBtns.forEach((btn) => {
			const on = Number(btn.dataset.gridCols) === cols;
			btn.classList.toggle('active', on);
			btn.setAttribute('aria-pressed', on);
		});
		grid.classList.toggle('is-mobile', cols === 1);
		layout();
	};
	viewBtns.forEach((btn) => btn.addEventListener('click', () => setCols(Number(btn.dataset.gridCols))));

	const observer = new ResizeObserver(layout);
	observer.observe(grid);
	setCols(gridCols);

	return { destroy: () => { observer.disconnect(); cancelAnimationFrame(raf); } };
}


/* 8 -- Textos fijos (menú, botones, Play...): los dos idiomas a la vez, porque son cortos */

const TEXT_NAMES = {
	'site.title': 'Título de la pestaña', 'site.description': 'Descripción para Google', 'header.role': 'Línea 1',
	'header.from': 'Línea que rota (1)', 'header.based': 'Línea que rota (2)', 'nav.about': 'About', 'nav.work': 'Work', 'nav.contact': 'Contact',
	'nav.play': 'Play', 'project.close': 'Cerrar proyecto', 'play.text': 'Texto de partida', 'play.hint-text': 'Aviso del texto',
	'play.hint-controls': 'Aviso de los controles', 'play.controls': 'Botón (móvil)', 'play.close': 'Botón al abrir (móvil)',
};

function viewTexts() {
	const view = template('texts');
	host.append(view);
	const box = $('[data-texts]', view);
	UI.forEach(([group, texts]) => {
		const title = document.createElement('h3');
		title.className = 'admin-subtitle';
		title.textContent = group;
		const list = document.createElement('ul');
		list.className = 'admin-tag-list';
		Object.entries(texts).forEach(([key, [, en]]) => {
			const li = document.createElement('li');
			li.className = 'admin-text-row';
			const name = document.createElement('span');
			name.className = 'admin-work-meta';
			name.textContent = TEXT_NAMES[key] || en;
			li.append(name, ...LANGS.map((l) => langInput(data.ui[key], l)));
			list.append(li);
		});
		box.append(title, list);
	});
}


/* 9 -- Inicio (GitHub o carpeta)
	GitHub: repositorio y clave. La clave se guarda solo en este navegador: hasta cerrar la pestaña o,
	con "Recordar en este ordenador", hasta pulsar Salir.
	Carpeta:
		1. ¿Hay una carpeta recordada? Si ya hay permiso se abre; si no, botón "Continuar con <carpeta>".
		2. Si no, botón "Elegir carpeta". Debe tener content.json.
*/

const start = $('[data-start]');
const admin = $('[data-admin]');
const startError = $('[data-start-error]');
const resumeBtn = $('[data-folder-resume]');

function startMessage(message) {
	startError.textContent = message;
	startError.hidden = !message;
}

async function open(handle) {
	let json;
	try {
		const file = await (await handle.getFileHandle('content.json')).getFile();
		json = JSON.parse(await file.text());
	} catch (err) {
		console.error(err);
		startMessage(err instanceof SyntaxError
			? 'content.json tiene un error y no se puede leer.'
			: github ? err.message : `«${handle.name}» no tiene content.json. Elige la carpeta del proyecto (02 Project).`);
		return false;
	}
	root = handle;
	urls.forEach((url) => URL.revokeObjectURL(url));
	urls.clear();
	data = normalize(json);
	if (!github) await kvSet('root', handle);
	start.hidden = true;
	admin.hidden = false;
	saveBtn.textContent = github ? 'Publicar' : 'Guardar';
	$('[data-folder-name]').textContent = github ? github.repo : `📁 ${handle.name}`;
	$('[data-github-exit]').hidden = !github;
	setDirty(false);
	let last = { name: 'about' };
	try { last = JSON.parse(sessionStorage.getItem('admin-view')) || last; } catch { /* vista por defecto */ }
	go(last.name, last.index);
	return true;
}

/* -- GitHub */

const githubForm = $('[data-github-form]');
const GH_KEY = 'admin-github';

async function openGitHub({ repo, token }) {
	const btn = $('button', githubForm);
	startMessage('');
	btn.disabled = true;
	btn.textContent = 'Entrando…';
	try {
		github = await connect({ repo, token });
		// lista de versiones ligeras, para ver las fotos sin bajar las grandes
		github.light = github.files.has(`${PROJECTS_DIR}/web.json`)
			? JSON.parse(await (await github.read(`${PROJECTS_DIR}/web.json`)).text()) : {};
		if (await open(github.root)) return true;
	} catch (err) {
		console.error(err);
		startMessage(err.message);
	} finally {
		btn.disabled = false;
		btn.textContent = 'Entrar';
	}
	github = null;
	return false;
}

githubForm.addEventListener('submit', async (e) => {
	e.preventDefault();
	// admite también la dirección entera (https://github.com/usuario/repositorio)
	const repo = githubForm.repo.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '');
	const token = githubForm.token.value.trim();
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return startMessage('El repositorio se escribe así: usuario/repositorio');
	if (!token) return startMessage('Falta la clave.');
	const saved = JSON.stringify({ repo, token });
	if (!await openGitHub({ repo, token })) return;
	githubForm.token.value = '';
	localStorage.removeItem(GH_KEY);
	(githubForm.remember.checked ? localStorage : sessionStorage).setItem(GH_KEY, saved);
	localStorage.setItem('admin-repo', repo);
});

$('[data-github-exit]').addEventListener('click', () => {
	if (dirty && !window.confirm('Hay cambios sin publicar. ¿Salir y perderlos?')) return;
	dirty = false;
	[localStorage, sessionStorage].forEach((s) => s.removeItem(GH_KEY));
	location.reload();
});

/* -- Carpeta */

$('[data-folder-pick]').addEventListener('click', async () => {
	try {
		const handle = await window.showDirectoryPicker({ id: 'portfolio', mode: 'readwrite' });
		await open(handle);
	} catch (err) {
		if (err.name !== 'AbortError') startMessage('No se pudo abrir la carpeta.');
	}
});

(async function init() {
	githubForm.repo.value = localStorage.getItem('admin-repo') || '';
	const login = sessionStorage.getItem(GH_KEY) || localStorage.getItem(GH_KEY);
	if (login && await openGitHub(JSON.parse(login))) return;
	if (!('showDirectoryPicker' in window)) {
		$('[data-folder]').hidden = true;   // la carpeta solo funciona en Chrome o Edge
		return;
	}
	const saved = await kvGet('root');
	if (!saved) return;
	if (await saved.queryPermission({ mode: 'readwrite' }) === 'granted') return open(saved);
	resumeBtn.textContent = `Continuar con «${saved.name}»`;
	resumeBtn.hidden = false;
	resumeBtn.addEventListener('click', async () => {
		if (await saved.requestPermission({ mode: 'readwrite' }) === 'granted') open(saved);
	});
}());

