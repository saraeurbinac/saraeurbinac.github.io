/*
	El gestor sobre GitHub: lee y escribe en el repositorio de la web, desde el navegador (sin servidor).
	GitHub Pages actualiza la web con cada publicación (.github/workflows/pages.yml).

	const store = await connect({ repo: 'usuario/repositorio', token });
	store.root        se usa como una carpeta del ordenador (mismos métodos que FileSystemDirectoryHandle)
	                  Lo que se escribe queda en memoria (store.pending) hasta publicar
	store.publish()   sube todo lo pendiente en un solo commit

	El token es una clave de GitHub (fine-grained) con permiso solo para este repositorio (Contents: read and write).
*/

const API = 'https://api.github.com';
const MAX_FILE = 25 * 1024 * 1024;   // bytes por archivo
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', json: 'application/json' };
const typeOf = (path) => TYPES[path.split('.').pop().toLowerCase()] || '';

export class GitHubError extends Error {
	constructor(message, code) {
		super(message);
		this.code = code;
	}
}

function toBase64(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

export async function connect({ repo, token }) {
	const store = new Store(repo, token);
	await store.load();
	return store;
}

class Store {
	constructor(repo, token) {
		this.repo = repo;
		this.token = token;
		this.pending = new Map();        // ruta -> Blob, sin publicar
		this.uploaded = new WeakMap();   // Blob -> sha, si ya se subió (al reintentar no se sube otra vez)
		this.root = this.dir('');
	}

	async api(path, { method = 'GET', body, raw = false } = {}) {
		let res;
		try {
			res = await fetch(`${API}/repos/${this.repo}${path}`, {
				method,
				cache: 'no-store',
				headers: {
					Authorization: `Bearer ${this.token}`,
					Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
				},
				body: body && JSON.stringify(body),
			});
		} catch {
			throw new GitHubError('No hay conexión con GitHub. Prueba otra vez.', 'network');
		}
		if (res.ok) return raw ? res.blob() : res.json();
		const { status } = res;
		if (status === 401) throw new GitHubError('La clave no es válida o ha caducado.', status);
		if (res.headers.get('x-ratelimit-remaining') === '0') throw new GitHubError('GitHub pide una pausa por exceso de uso. Prueba en un rato.', 'limit');
		if (status === 403) throw new GitHubError('La clave no tiene permiso de escritura (Contents: Read and write).', status);
		if (status === 404) throw new GitHubError(method === 'GET'
			? 'No encuentro el repositorio, o la clave no tiene acceso a él.'
			: 'La clave no tiene permiso de escritura (Contents: Read and write).', status);
		if (status === 409 && method === 'GET') throw new GitHubError('El repositorio está vacío: sube antes la web.', status);
		throw new GitHubError(`GitHub ha respondido con un error (${status}).`, status);
	}

	// estado del repositorio: último commit y lista de archivos { ruta: sha }
	async snapshot() {
		const ref = await this.api(`/git/ref/heads/${this.branch.split('/').map(encodeURIComponent).join('/')}`);
		const commit = await this.api(`/git/commits/${ref.object.sha}`);
		const tree = await this.api(`/git/trees/${commit.tree.sha}?recursive=1`);
		if (tree.truncated) throw new GitHubError('El repositorio tiene demasiados archivos.', 'big');
		const files = new Map(tree.tree.filter((f) => f.type === 'blob').map((f) => [f.path, f]));
		return { head: ref.object.sha, tree: commit.tree.sha, files };
	}

	async load() {
		this.branch = (await this.api('')).default_branch;
		const snap = await this.snapshot();
		// la web puede estar en la raíz del repositorio o dentro de una carpeta
		const content = [...snap.files.keys()].filter((p) => /(^|\/)content\.json$/.test(p)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
		if (!content) throw new GitHubError('En ese repositorio no está content.json. ¿Has subido la web?', 'content');
		this.prefix = content.slice(0, -'content.json'.length);
		this.use(snap);
	}

	use({ head, tree, files }) {
		this.head = head;
		this.tree = tree;
		this.files = new Map([...files].filter(([p]) => p.startsWith(this.prefix)).map(([p, f]) => [p.slice(this.prefix.length), f]));
	}

	// ruta real de un archivo; sin distinguir mayúsculas, porque en el Mac foto.jpg y Foto.jpg son el mismo
	find(path) {
		if (this.pending.has(path) || this.files.has(path)) return path;
		const low = path.toLowerCase();
		return [...this.pending.keys(), ...this.files.keys()].find((p) => p.toLowerCase() === low);
	}

	async read(path) {
		const blob = this.pending.get(path) || await this.api(`/git/blobs/${this.files.get(path).sha}`, { raw: true });
		return new File([blob], path.split('/').pop(), { type: typeOf(path) });
	}

	dir(path) {
		const store = this;
		const at = (name) => (path ? `${path}/${name}` : name);
		const all = () => new Set([...store.files.keys(), ...store.pending.keys()]);
		const missing = () => { throw new DOMException('No existe', 'NotFoundError'); };
		return {
			kind: 'directory',
			name: path.split('/').pop(),
			async getDirectoryHandle(name, { create = false } = {}) {
				const start = `${at(name)}/`;
				if (!create && ![...all()].some((p) => p.startsWith(start))) missing();
				return store.dir(at(name));
			},
			async getFileHandle(name, { create = false } = {}) {
				const real = create ? at(name) : store.find(at(name));
				return real ? store.file(real) : missing();
			},
			async* entries() {
				const start = path ? `${path}/` : '';
				for (const p of all()) {
					const name = p.slice(start.length);
					if (p.startsWith(start) && !name.includes('/')) yield [name, store.file(p)];
				}
			},
		};
	}

	file(path) {
		return {
			kind: 'file',
			name: path.split('/').pop(),
			getFile: () => this.read(path),
			createWritable: async () => {
				let blob = null;
				return {
					write: async (data) => {
						if (data.size > MAX_FILE) throw new GitHubError(`${path.split('/').pop()}: pesa más de 25 MB. Redúcelo antes de subirlo.`, 'size');
						blob = data;
					},
					close: async () => { this.pending.set(path, blob); },
				};
			},
		};
	}

	async upload(path, onFile) {
		const blob = this.pending.get(path);
		if (!this.uploaded.has(blob)) {
			const { sha } = await this.api('/git/blobs', { method: 'POST', body: { content: await toBase64(blob), encoding: 'base64' } });
			this.uploaded.set(blob, sha);
		}
		onFile();
		return { path: this.prefix + path, mode: '100644', type: 'blob', sha: this.uploaded.get(blob) };
	}

	// sube lo pendiente en un commit. use(ruta): false = no hace falta (p. ej. una foto añadida y quitada)
	// Si content.json ha cambiado en GitHub desde que se abrió el gestor, da el error 'conflict' (force: publica igualmente)
	async publish({ use = () => true, force = false, onProgress = () => {}, message = 'Actualiza el contenido desde /admin' } = {}) {
		const now = await this.snapshot();
		if (now.head !== this.head) {
			const key = `${this.prefix}content.json`;
			if (!force && now.files.get(key)?.sha !== this.files.get('content.json')?.sha) {
				throw new GitHubError('El contenido ha cambiado en otro sitio desde que abriste el gestor.', 'conflict');
			}
			await this.mergeList(now);
			this.use(now);
		}
		const paths = [...this.pending.keys()].filter(use);
		const sending = new Map(paths.map((p) => [p, this.pending.get(p)]));
		let done = 0;
		const tree = [];
		for (const path of paths) tree.push(await this.upload(path, () => onProgress(++done, paths.length)));

		const newTree = await this.api('/git/trees', { method: 'POST', body: { base_tree: this.tree, tree } });
		const commit = await this.api('/git/commits', { method: 'POST', body: { message, tree: newTree.sha, parents: [this.head] } });
		await this.api(`/git/refs/heads/${this.branch.split('/').map(encodeURIComponent).join('/')}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });

		this.head = commit.sha;
		this.tree = newTree.sha;
		tree.forEach((f, i) => {
			this.files.set(paths[i], { path: f.path, sha: f.sha });
			// si se ha vuelto a escribir mientras se publicaba, sigue pendiente
			if (this.pending.get(paths[i]) === sending.get(paths[i])) this.pending.delete(paths[i]);
		});
	}

	// web.json (versiones ligeras): si también ha cambiado en GitHub, se juntan las dos listas
	async mergeList(now) {
		const path = 'img/projects-web/web.json';
		const theirs = now.files.get(this.prefix + path);
		const mine = this.pending.get(path);
		if (!mine || !theirs || theirs.sha === this.files.get(path)?.sha) return;
		const read = async (sha) => (sha ? JSON.parse(await (await this.api(`/git/blobs/${sha}`, { raw: true })).text()) : {});
		const [base, remote, local] = [await read(this.files.get(path)?.sha), await read(theirs.sha), JSON.parse(await mine.text())];
		const news = Object.entries(local).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key]));
		this.pending.set(path, new Blob([JSON.stringify({ ...remote, ...Object.fromEntries(news) }, null, 2)], { type: 'application/json' }));
	}
}
