// Obsidian defines activeDocument and activeWindow on every window. The code
// under test uses them, so point them at the test runner's DOM.
Object.assign(globalThis, { activeDocument: document, activeWindow: window });

// The app bundles React with a default export, as the code imports it. In the
// tests it is a CommonJS module, which has none.
for (const name of ['react', 'react-dom']) {
  const module = require(name) as { default?: unknown };
  module.default = module;
}

// What Obsidian adds to every node, as far as the code under test uses it.
Object.defineProperties(Node.prototype, {
  doc: {
    configurable: true,
    writable: true,
    value: document,
  },
  win: {
    configurable: true,
    writable: true,
    value: window,
  },
  instanceOf: {
    configurable: true,
    value(this: Node, type: new () => unknown) {
      return this instanceof type;
    },
  },
});
Object.defineProperty(Element.prototype, 'hasClass', {
  configurable: true,
  value(this: Element, cls: string) {
    return this.classList.contains(cls);
  },
});
