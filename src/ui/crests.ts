import type { FighterId } from '../sim/types';

export function getFighterCrestSVG(fighterId: FighterId, color = '#D9B25F'): string {
  switch (fighterId) {
    case 'frieren':
      // Gold crescent staff ring cradling a crimson gemstone orb
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true" class="crest-svg">
        <path d="M18 4a11 11 0 1 0 9.8 16.05A8.4 8.4 0 1 1 18 4Z" stroke="${color}" stroke-width="1.8" fill="rgba(217,178,95,0.14)"/>
        <polygon points="18,10.5 22.2,15 18,19.5 13.8,15" fill="#B92A38" stroke="#F3D37A" stroke-width="1"/>
        <line x1="18" y1="25.5" x2="18" y2="33" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
        <circle cx="18" cy="15" r="1.4" fill="#FFF3F5"/>
      </svg>`;
    case 'fern':
      // Silver-lilac butterfly hair clip emblem
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true" class="crest-svg">
        <path d="M18 18C14 9 6.5 8.5 6 15.5c-.4 5 5.5 7 12 2.5Z" stroke="${color}" stroke-width="1.6" fill="rgba(183,133,245,0.22)"/>
        <path d="M18 18c4-9 11.5-9.5 12-2.5.4 5-5.5 7-12 2.5Z" stroke="${color}" stroke-width="1.6" fill="rgba(183,133,245,0.22)"/>
        <path d="M18 18c-3.5 3-8.5 7.5-5.5 10.5 2.5 2.2 5-.5 5.5-10.5Z" stroke="${color}" stroke-width="1.4" fill="rgba(215,174,255,0.16)"/>
        <path d="M18 18c3.5 3 8.5 7.5 5.5 10.5-2.5 2.2-5-.5-5.5-10.5Z" stroke="${color}" stroke-width="1.4" fill="rgba(215,174,255,0.16)"/>
        <line x1="18" y1="11" x2="18" y2="27" stroke="#F0EFF4" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
    case 'aura':
      // Golden Scales of Obedience emblem
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true" class="crest-svg">
        <line x1="18" y1="6" x2="18" y2="30" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="6.5" y1="12" x2="29.5" y2="12" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="12.5" y1="30" x2="23.5" y2="30" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M8.5 12L5.5 21h6L8.5 12Z" stroke="${color}" stroke-width="1.3" fill="rgba(224,64,251,0.16)"/>
        <path d="M27.5 12l-3 9h6l-3-9Z" stroke="${color}" stroke-width="1.3" fill="rgba(255,213,79,0.2)"/>
        <circle cx="18" cy="6.5" r="2" fill="#E040FB" stroke="${color}" stroke-width="1.2"/>
      </svg>`;
    case 'ubel':
      // Curved bladed spear-staff razor slash emblem
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true" class="crest-svg">
        <line x1="7" y1="29" x2="27" y2="9" stroke="${color}" stroke-width="1.9" stroke-linecap="round"/>
        <path d="M29 7l-9 2.5 6.5 6.5L29 7Z" fill="rgba(82,255,184,0.32)" stroke="#52FFB8" stroke-width="1.4"/>
        <path d="M12 12c4.5 1 9 4.5 12 11.5" stroke="#E8FFF5" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M22 26c-4-1.5-8.5-4.5-12-10" stroke="#7AE582" stroke-width="1.2" stroke-dasharray="2.5 2"/>
      </svg>`;
    case 'serie':
      // Concentric Living Grimoire rune halo & solar star
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true" class="crest-svg">
        <circle cx="18" cy="18" r="12" stroke="${color}" stroke-width="1.5" fill="rgba(255,217,102,0.1)"/>
        <circle cx="18" cy="18" r="7.5" stroke="#FFF3B0" stroke-width="1.2" stroke-dasharray="3 2"/>
        <polygon points="18,4.5 20.5,15.5 31.5,18 20.5,20.5 18,31.5 15.5,20.5 4.5,18 15.5,15.5" fill="rgba(255,183,3,0.28)" stroke="${color}" stroke-width="1"/>
        <circle cx="18" cy="18" r="2.2" fill="#FFF3B0"/>
      </svg>`;
  }
}

export function getAuraRingSVG(): string {
  return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" class="aura-svg">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2" opacity="0.85"/>
    <circle cx="12" cy="12" r="5" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="12" cy="12" r="2" fill="currentColor"/>
  </svg>`;
}
