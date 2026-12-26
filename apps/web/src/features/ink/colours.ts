export const INKS: [string, string][] = [
  ['Black', '#0b0b0b'], ['Grey', '#6b7280'], ['Red', '#d3221c'], ['Orange', '#d9730d'], ['Green', '#2f7d46'],
  ['Teal', '#147d82'], ['Blue', '#1f5fbf'], ['Violet', '#6b4fb3'], ['Pink', '#b8437f'], ['Brown', '#8a5a34'],
];
export const MARKERS: [string, string][] = [
  ['Yellow', '#ffe14d'], ['Green', '#a5e887'], ['Blue', '#9bd7ff'], ['Pink', '#ffb0d0'], ['Orange', '#ffc27a'], ['Violet', '#d3bdff'],
];
export const TAPES: [string, string][] = [
  ['Ochre', '#e3b341'], ['Clay', '#cb9075'], ['Green', '#79b388'], ['Blue', '#7da3d6'], ['Violet', '#a395d8'], ['Grey', '#9aa1ad'],
];
export const colourName = (c: string) => [...INKS, ...MARKERS, ...TAPES].find(([, v]) => v === c)?.[0].toLowerCase() ?? 'own colour';
