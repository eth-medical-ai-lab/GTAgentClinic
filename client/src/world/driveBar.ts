/**
 * The keys at the bottom of the screen while you drive the ambulance (joyride.ts). They stay as long as
 * you are at the wheel (a hint fades within seconds), and the siren's key shows whether it is on.
 */
const KEYS: [keys: string[], what: string][] = [
  [['W', 'A', 'S', 'D'], 'Drive'],
  [['Shift'], 'Faster'],
  [['Space'], 'Horn'],
  [['E'], 'Get out'],
];

export class DriveBar {
  private el = document.createElement('div');
  private siren: HTMLElement;
  private state = document.createElement('b');

  constructor(container: HTMLElement) {
    this.el.className = 'wl-drive';
    this.siren = this.entry(['Q'], 'Lights & siren');
    this.siren.classList.add('wl-drive-siren');
    this.siren.append(this.state);
    for (const [keys, what] of KEYS) this.entry(keys, what);
    this.update(false, false);
    container.append(this.el);
  }

  private entry(keys: string[], what: string): HTMLElement {
    const item = document.createElement('span');
    for (const k of keys) item.append(Object.assign(document.createElement('kbd'), { textContent: k }));
    item.append(` ${what} `);
    this.el.append(item);
    return item;
  }

  /** every frame */
  update(show: boolean, siren: boolean) {
    if (this.el.hidden === show) this.el.hidden = !show;
    const word = siren ? 'ON' : 'OFF';
    if (this.state.textContent === word) return;
    this.state.textContent = word;
    this.siren.classList.toggle('on', siren);
  }

  dispose() {
    this.el.remove();
  }
}
