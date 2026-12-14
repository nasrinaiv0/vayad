import {createElement} from 'react';

// Same lens controls as the supplied liquid-glass example. Render locally against
// the live background so neither a third-party script nor a WebGL context is needed.
const lens = {radius: 30, refraction: 100, dispersion: 63, highlight: 100, blur: 0};
const strength = lens.refraction / 10;
const split = lens.dispersion / 100;

export function PlanGlass() {
  return createElement('liquid-glass', {
    ...lens, 'aria-hidden': true, className: 'plan-glass',
    style: {borderRadius: lens.radius / 1.5, opacity: lens.highlight / 100},
  });
}

/** Keep the distortion and colour separation off the labels and native radio inputs. */
export function PremiumLight() {
  return <div className="premium-backdrop" aria-hidden="true" inert>
    <div className="premium-sky"/>
    <div className="premium-sky premium-dusk"/>
    <svg className="premium-waves" viewBox="0 0 900 320" preserveAspectRatio="none" focusable="false">
      <defs>
        <filter id="plan-lens" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          <feTurbulence baseFrequency=".016 .024" numOctaves={1} seed={12} result="field"/>
          <feDisplacementMap in="SourceGraphic" in2="field" scale={strength} xChannelSelector="R" yChannelSelector="G" result="bent"/>
          <feOffset in="bent" dx={split} result="warm"/>
          <feColorMatrix in="warm" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
          <feOffset in="bent" dx={-split} result="cool"/>
          <feColorMatrix in="cool" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="cyan"/>
          <feBlend in="red" in2="cyan" mode="screen"/>
        </filter>
        <linearGradient id="silk" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="currentColor" stopOpacity=".12"/>
          <stop offset=".18" stopColor="currentColor"/>
          <stop offset=".34" stopColor="#fff7dd" stopOpacity=".45"/>
          <stop offset=".51" stopColor="currentColor" stopOpacity=".15"/>
          <stop offset=".7" stopColor="currentColor" stopOpacity=".55"/>
          <stop offset=".84" stopColor="#fff9e7"/>
          <stop offset="1" stopColor="currentColor" stopOpacity=".2"/>
        </linearGradient>
        <linearGradient id="satin" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".6"/>
          <stop offset="1" stopColor="currentColor" stopOpacity="0"/>
        </linearGradient>
      </defs>
      <path d="M-8 80 C186 0 248 231 452 209 S756 14 908 103 V313 H-8 Z" fill="url(#satin)" opacity=".22"/>
      <g fill="none" stroke="url(#silk)">
        {Array.from({length: 34}, (_, i) =>
          <path key={i} opacity={i === 0 ? .95 : .36 - i * .009} strokeWidth={i === 0 ? 1.5 : .8}
            d={`M-8 ${80+i*4} C186 ${-i*2} 248 ${231+i} 452 ${209+i} S756 ${14-i} 908 ${103+i*4}`}/>)}
        {Array.from({length: 22}, (_, i) =>
          <path key={i} opacity={.23 - i * .009} strokeWidth={.85}
            d={`M-8 ${165-i*3} C180 ${167-i*4} 176 ${232+i} 452 204 S695 ${93+i*4} 908 ${38+i*2}`}/>)}
      </g>
    </svg>
    <div className="premium-light"/>
  </div>;
}
