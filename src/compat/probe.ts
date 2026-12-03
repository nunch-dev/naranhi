export const capabilityProbe = `(function () {
  var css = function (a, b) {
    if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
    return b ? CSS.supports(a, b) : CSS.supports(a);
  };
  return {
    'Array.prototype.toSorted': typeof Array.prototype.toSorted === 'function',
    'Array.fromAsync': typeof Array.fromAsync === 'function',
    'Object.groupBy': typeof Object.groupBy === 'function',
    'Promise.withResolvers': typeof Promise.withResolvers === 'function',
    'URL.canParse': typeof URL.canParse === 'function',
    'Temporal': typeof Temporal !== 'undefined',
    'crypto.randomUUID': typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function',
    'Popover API': typeof HTMLElement.prototype.showPopover === 'function',
    'CSS :has()': css('selector(:has(*))'),
    'CSS subgrid': css('grid-template-columns', 'subgrid'),
    'CSS container queries': css('container-type', 'inline-size'),
    'CSS view timelines': css('animation-timeline', 'view()'),
    'CSS view transitions': typeof document.startViewTransition === 'function',
    'CSS @starting-style': typeof CSSStartingStyleRule !== 'undefined'
  };
})()`;
