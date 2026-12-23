/*
	Masonry de los proyectos (lo usan la web, js/main.js, y el gestor, admin/admin.js, para que se vea igual)
	2 columnas (1 en size-s), con dos tamaños fijos (la imagen se recorta con object-fit: cover):
		horizontal  1 col, 1 unidad de alto
		vertical    1 col, proporción 4/5 (PORTRAIT) = 2 unidades (2 horizontales + gap = 1 vertical)
		wide        todas las columnas, proporción 3/2 (WIDE) (wide: true en content.json).
	Con 1 columna (size-s) cada una ocupa todo el ancho: horizontal 3/2 (LANDSCAPE_S) o vertical 4/5, según la imagen.
	La orientación sale de la imagen (cell.ratio = ancho / alto; más alta que ancha = vertical; si no, horizontal).
	Orden: el de content.json, pero rellenando huecos (arrangeGrid). Con 1 columna puede tener el suyo (orderForMobile).
*/

// proporción (ancho / alto) de las verticales; las horizontales salen de ella
export const PORTRAIT = 4 / 5;
// proporción de las anchas (solo con 2 columnas; en size-s van como las demás)
export const WIDE = 3 / 2;
// proporción de las horizontales con 1 columna (size-s)
export const LANDSCAPE_S = 3 / 2;

// orden con 1 columna: names es la lista de archivos en su orden (mediaS en content.json). Sin ella, el de escritorio.
// Lo que no esté en la lista (p. ej. una foto añadida después) va al final. nameOf: de un elemento a su archivo
export function orderForMobile(items, names, nameOf = (item) => item.src) {
	if (!names || !names.length) return items;
	const at = (item) => {
		const i = names.indexOf(nameOf(item));
		return i < 0 ? names.length : i;
	};
	return items.map((item, i) => ({ item, i })).sort((a, b) => at(a.item) - at(b.item) || a.i - b.i).map(({ item }) => item);
}

export const unitsOf = (cell, cols = 2) => ((cell.wide && cols > 1) || (cell.ratio || 0.75) < 1 ? 2 : 1); // sin cargar aún: vertical

// decide el orden: cada imagen va a la columna más baja. Si toca una wide y las columnas no están
// igualadas, se adelanta una imagen de después que tape el hueco; si no hay ninguna, la wide se
// coloca antes, en el último punto en que las columnas estaban igualadas.
export function arrangeGrid(cells, cols) {
	if (cols < 2) return cells;
	const out = [];
	const queue = [...cells];
	let heights = [0, 0];
	let even = null;                  // último punto con las columnas igualadas (nunca antes de la primera)
	const movedBack = new Set();
	const place = (cell) => {
		if (cell.wide) heights = heights.map(() => Math.max(...heights) + 2);
		else heights[heights.indexOf(Math.min(...heights))] += unitsOf(cell);
		out.push(cell);
		if (heights[0] === heights[1]) even = { count: out.length, heights: [...heights] };
	};
	while (queue.length) {
		const next = queue[0];
		const hole = Math.abs(heights[0] - heights[1]);
		if (next.wide && hole && out.length) {
			// 1. una imagen de después que tape el hueco (primero la que encaja justo)
			const fits = (u) => queue.findIndex((c, j) => j > 0 && !c.wide && unitsOf(c) === u);
			let j = fits(Math.min(hole, 2));
			if (j < 0 && hole > 1) j = fits(1);
			if (j >= 0) {
				place(queue.splice(j, 1)[0]);
				continue;
			}
			// 2. la wide va antes, donde las columnas estaban igualadas
			if (even && even.count < out.length && !movedBack.has(next)) {
				movedBack.add(next);
				const back = out.splice(even.count);
				queue.splice(0, 1, next, ...back);
				heights = [...even.heights];
				continue;
			}
		}
		place(queue.shift());
	}
	return out;
}

// posición de cada celda (en px) para un ancho dado: [{ cell, left, top, width, height }] y el alto total
export function layoutCells(cells, { cols = 2, width, gap = 0 }) {
	if (cols < 2) {
		let top = 0;
		const boxes = cells.map((cell) => {
			const height = width / (unitsOf(cell, 1) === 2 ? PORTRAIT : LANDSCAPE_S);
			const box = { cell, left: 0, top, width, height };
			top += height + gap;
			return box;
		});
		return { boxes, height: Math.max(0, top - gap) };
	}
	const colW = (width - gap * (cols - 1)) / cols;
	const short = (colW / PORTRAIT - gap) / 2;   // alto de 1 unidad (una vertical, PORTRAIT, mide 2 unidades + gap)
	const step = short + gap;
	const heights = new Array(cols).fill(0);   // en unidades
	let offset = 0;                            // px que suman las anchas (no van en unidades)
	const boxes = arrangeGrid(cells, cols).map((cell) => {
		if (cell.wide) {
			// ancha: debajo de la columna más alta; las dos siguen igualadas debajo de ella
			const row = Math.max(...heights);
			const top = row * step + offset;
			const height = width / WIDE;
			heights.fill(row);
			offset += height + gap;
			return { cell, left: 0, top, width, height };
		}
		const units = unitsOf(cell, cols);
		const col = heights.indexOf(Math.min(...heights));
		const top = heights[col] * step + offset;
		heights[col] += units;
		return { cell, left: col * (colW + gap), top, width: colW, height: units * step - gap };
	});
	return { boxes, height: Math.max(0, Math.max(...heights) * step + offset - gap) };
}
