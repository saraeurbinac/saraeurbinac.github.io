/*
	Idiomas y direcciones (lo usan la web, js/main.js, y el gestor, admin/admin.js)

	Idiomas: español (por defecto) e inglés (/en).
	Un texto traducido es { es: ..., en: ... } (el valor puede ser un texto o una lista de párrafos).
	Si falta en un idioma, se ve el del otro.

	Direcciones:
		/  /about  /work  /contact  /play  /work/<slug de un proyecto>      español
		/en  /en/about  ...  /en/work/<slug>                                 inglés
	Al publicar, .github/paginas.rb crea una página para cada una (sin ella, GitHub Pages daría error al entrar o recargar).
*/

export const LANGS = ['es', 'en'];
export const DEFAULT_LANG = 'es';
export const SECTIONS = ['about', 'work', 'contact', 'play'];

const filled = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');
export const isTranslated = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && ('es' in v || 'en' in v);

// texto en un idioma (o en el otro, si falta)
export function tr(value, lang) {
	if (!isTranslated(value)) return value;
	if (filled(value[lang])) return value[lang];
	return LANGS.map((l) => value[l]).find(filled) ?? '';
}

/* Textos fijos de la web (menú, botones, controles de Play...). Estos son los de partida:
	mandan los de content.json (ui), que se editan en /admin > Textos.
	En el html, data-i18n="clave" pone el texto y data-i18n-tip="clave" el nombre que sale junto al ratón.
*/
export const UI = [
	['Cabecera', {
		'site.title': ['Sara Urbina — Diseñadora gráfica', 'Sara Urbina — Graphic designer'],
		'site.description': ['Sara Urbina, diseñadora gráfica de Caracas, Venezuela. Portfolio de dirección de arte, identidad, editorial y fotografía.', 'Sara Urbina, graphic designer from Caracas, Venezuela. Portfolio of art direction, identity, editorial and photography.'],
		'header.role': ['Diseñadora gráfica', 'Graphic designer'],
		'header.from': ['De Caracas, Venezuela', 'From Caracas, Venezuela'],
		'header.based': ['Vivo en Madrid, España', 'Based in Madrid, Spain'],
	}],
	['Menú', {
		'nav.about': ['Sobre mí', 'About'],
		'nav.work': ['Proyectos', 'Work'],
		'nav.contact': ['Contacto', 'Contact'],
		'nav.play': ['Play', 'Play'],
		'project.close': ['Cerrar', 'Close'],
	}],
	['Play', {
		'play.text': ['¡escribe!', 'type here!'],
		'play.hint-text': ['Escribe lo que quieras', 'Type anything here'],
		'play.hint-controls': ['Contrólalo todo aquí', 'Control everything here'],
		'play.controls': ['Controles', 'Controls'],
		'play.close': ['Cerrar', 'Close'],
		'play.share': ['Compartir', 'Share'],
		'play.weight': ['Grosor', 'Font weight'],
		'play.blur-type': ['Tipo de blur', 'Blur type'],
		'play.blur': ['Blur', 'Blur'],
		'play.shape': ['Forma', 'Shape'],
		'play.angle': ['Ángulo', 'Angle'],
		'play.frequency': ['Frecuencia', 'Frequency'],
		'play.uniform': ['Uniforme', 'Uniform'],
		'play.irregular': ['Irregular', 'Irregular'],
		'play.circle': ['Círculo', 'Circle'],
		'play.line': ['Línea', 'Line'],
		'play.cross': ['Cruz', 'Cross'],
		'play.diamond': ['Rombo', 'Diamond'],
		'play.square': ['Cuadrado', 'Square'],
	}],
];

const DEFAULTS = Object.fromEntries(UI.flatMap(([, texts]) => Object.entries(texts)).map(([key, [es, en]]) => [key, { es, en }]));

// texto fijo en un idioma: el de content.json y, si no está, el de partida
export function uiText(content, key, lang) {
	const own = content?.ui?.[key]?.[lang];
	return filled(own) ? own : DEFAULTS[key]?.[lang] ?? '';
}

// etiqueta (categoría) en un idioma: content.tags es la lista común [{ id, es, en }]; los proyectos guardan el id
export function tagName(content, id, lang) {
	const tag = (content?.tags || []).find((t) => t.id === id);
	return tag ? tr(tag, lang) || id : id;
}

// nombre para una url: sin acentos, espacios ni puntos (9.132.000 -> 9132000)
export function slugify(text) {
	return String(text || '')
		.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/(\d)\.(?=\d{3}(?!\d))/g, '$1')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 60)
		.replace(/-+$/, '');
}

// '/en/work/capsa' -> { lang: 'en', section: 'work', project: 'capsa' }. Lo que no existe es la home
export function parsePath(path) {
	const parts = decodeURIComponent(path).split('/').filter(Boolean);
	const lang = LANGS.includes(parts[0]) && parts[0] !== DEFAULT_LANG ? parts.shift() : DEFAULT_LANG;
	const section = SECTIONS.includes(parts[0]) ? parts[0] : '';
	return { lang, section, project: section === 'work' ? parts[1] || '' : '' };
}

export function buildPath({ lang = DEFAULT_LANG, section = '', project = '' }) {
	return `/${[lang === DEFAULT_LANG ? '' : lang, section, section === 'work' ? project : ''].filter(Boolean).join('/')}`;
}
