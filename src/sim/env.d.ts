// structuredClone existe en Node, navegadores y workers; se declara para no incluir DOM.
declare function structuredClone<T>(value: T): T;
