/*
	Contenido de la web: content.json (en la raíz). Se edita con el gestor, /admin.
		about     { text: ['párrafo', ...], photo: 'img/...' }
		contact   { text: ['párrafo', ...], email, video: 'video/...' }
		projects  lista de proyectos (ver el formato en admin/admin.js o en el propio content.json):
		          id, title, year, tags, description (párrafos), credits [['Label', 'value']], folder, media
*/

export default async function loadContent(base = '') {
	try {
		const res = await fetch(`${base}content.json`, { cache: 'no-cache' });
		if (!res.ok) throw new Error(res.status);
		return await res.json();
	} catch (err) {
		console.error('No se pudo leer content.json', err);
		return { about: {}, contact: {}, projects: [] };
	}
}

// versiones ligeras de las fotos y vídeos de los proyectos: { 'carpeta/archivo': { w, h, s, l | v } }
// Las crean el gestor (/admin, las fotos) y admin/optimizar.command (también los vídeos). Sin ellas se usan los originales
export async function loadLight() {
	try {
		const res = await fetch('img/projects-web/web.json', { cache: 'no-cache' });
		return res.ok ? await res.json() : {};
	} catch {
		return {};
	}
}
