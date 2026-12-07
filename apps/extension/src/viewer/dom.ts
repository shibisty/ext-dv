// Small DOM builder: pages are built from elements and text nodes (no innerHTML — safe by construction, as AMO requires).

type Kid = Node | string | number | null | undefined | false;
interface Props { id?: string; class?: string; title?: string; style?: string; data?: Record<string, string | number>; attrs?: Record<string, string>; text?: string; onclick?: (e: MouseEvent) => void }

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    if (props.id) el.id = props.id;
    if (props.class) el.className = props.class;
    if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
    if (props.title) el.title = props.title;
    if (props.style) el.setAttribute('style', props.style);
    if (props.data) for (const [k, v] of Object.entries(props.data)) el.dataset[k] = String(v);
    if (props.text !== undefined) el.textContent = props.text;
    if (props.onclick) { const f = props.onclick; el.addEventListener('click', (e) => f(e as MouseEvent)); }
  }
  for (const k of kids) if (k !== null && k !== undefined && k !== false) el.append(typeof k === 'number' ? String(k) : k);
  return el;
}

export function frag(...kids: Kid[]): DocumentFragment {
  const f = document.createDocumentFragment();
  for (const k of kids) if (k !== null && k !== undefined && k !== false) f.append(typeof k === 'number' ? String(k) : k);
  return f;
}

export function clear(el: Element): void {
  while (el.firstChild) el.firstChild.remove();
}
