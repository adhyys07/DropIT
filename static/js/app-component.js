// Move the existing interface into a reusable custom element's shadow root.
class DropitApp extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }
  mount(nodes) {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/css/dropit.css';
    this.shadowRoot.append(stylesheet, ...nodes);
  }
}
customElements.define('dropit-app', DropitApp);

export function mountApp() {
  const component = document.createElement('dropit-app');
  const nodes = Array.from(document.body.children).filter(
    node => node.tagName !== 'SCRIPT');
  document.body.prepend(component);
  component.mount(nodes);
  return component.shadowRoot;
}
