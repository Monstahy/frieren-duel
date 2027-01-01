import {
  CONTROL_BINDINGS,
  type CameraMode,
  type MatchConfig,
  type QualityPreference,
  type UICallbacks,
  type UIStateSnapshot,
  type UserSettings,
} from '../contracts';
import {
  AI_DIFFICULTY_IDS,
  AI_PROFILES,
  ARCADE_LADDER,
  ARENA_IDS,
  ARENAS,
  FIGHTER_IDS,
  ROSTER,
} from '../data';
import type { AIDifficulty, ArenaId, FighterId, MatchMode } from '../sim/types';
import { getFighterCrestSVG } from './crests';

export interface SelectionState {
  mode: MatchMode;
  activeSlot: 0 | 1;
  p1: FighterId;
  p2: FighterId;
  arenaId: ArenaId;
  difficulty: AIDifficulty;
}

export interface MenuViews {
  titleEl: HTMLElement;
  selectEl: HTMLElement;
  pauseEl: HTMLElement;
  resultsEl: HTMLElement;
  controlsModalEl: HTMLElement;
  settingsModalEl: HTMLElement;
  syncSelection(mode?: MatchMode): void;
  syncPause(snapshot: UIStateSnapshot): void;
  syncResults(snapshot: UIStateSnapshot): void;
  syncSettings(settings: UserSettings): void;
  setVisibleScreen(
    screen: 'TITLE' | 'SELECT' | 'NONE',
    paused: boolean,
    showResults: boolean,
  ): void;
  openControls(): void;
  closeControls(): void;
  openSettings(): void;
  closeSettings(): void;
  isModalOpen(): boolean;
  closeTopModal(): boolean;
  dispose(): void;
}

const MODE_LABELS: Readonly<Record<MatchMode, string>> = {
  arcade: 'Arcade',
  vs_cpu: 'VS CPU',
  local_2p: 'Local 2P',
  online_2p: 'Online 2P',
  practice: 'Practice',
};

const ARENA_SWATCHES: Readonly<Record<ArenaId, string>> = {
  sanctuary: 'linear-gradient(90deg, #6c9bd2 0%, #f6d8ae 55%, #4c7549 100%)',
  dungeon: 'linear-gradient(90deg, #0b0f1a 0%, #1d2842 50%, #66e0ff 100%)',
  citadel: 'linear-gradient(90deg, #1e1535 0%, #5d376e 60%, #d968a3 100%)',
};

export function createMenuViews(callbacks: UICallbacks): MenuViews {
  const selection: SelectionState = {
    mode: 'vs_cpu',
    activeSlot: 0,
    p1: 'frieren',
    p2: 'aura',
    arenaId: 'sanctuary',
    difficulty: 'normal',
  };

  // ==================== TITLE SCREEN ====================
  const titleEl = document.createElement('section');
  titleEl.className = 'title-screen';
  titleEl.dataset.testid = 'title-screen';

  const titleHeader = document.createElement('div');
  titleHeader.className = 'title-header';
  titleHeader.innerHTML = `
    <div class="title-eyebrow">Beyond Journey's End</div>
    <h1 class="title-heading" data-testid="title-heading">Frieren</h1>
    <div class="title-subtitle">3D Magic Duel</div>
    <p class="title-tagline">
      Master ordinary offensive magic, shatter hexagonal barriers, conceal your mana, and tip the Scales of Obedience.
    </p>
  `;

  const titleMenu = document.createElement('nav');
  titleMenu.className = 'title-menu';
  titleMenu.setAttribute('aria-label', 'Main Menu');

  const makeModeBtn = (
    testId: string,
    label: string,
    sub: string,
    mode: MatchMode,
    primary = false,
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'ui-btn ui-btn-primary' : 'ui-btn';
    btn.dataset.testid = testId;
    btn.innerHTML = `<span>${label}</span><span class="title-menu-sub">${sub}</span>`;
    btn.addEventListener('click', () => {
      callbacks.onUnlockAudio();
      selection.mode = mode;
      selection.activeSlot = 0;
      if (mode === 'arcade') {
        const firstStage = ARCADE_LADDER[0];
        if (firstStage) {
          selection.p2 = firstStage.opponent;
          selection.arenaId = firstStage.arenaId;
          selection.difficulty = firstStage.difficulty;
        }
      }
      syncSelection();
      callbacks.onNavigate('SELECT');
    });
    return btn;
  };

  titleMenu.appendChild(
    makeModeBtn('btn-mode-vs-cpu', 'Versus CPU', 'Free Duel', 'vs_cpu', true),
  );
  titleMenu.appendChild(
    makeModeBtn('btn-mode-arcade', 'Arcade', '4-Stage Journey', 'arcade'),
  );
  titleMenu.appendChild(
    makeModeBtn('btn-mode-local-2p', 'Local 2P', 'Split Keyboard', 'local_2p'),
  );
  const onlineBtn = document.createElement('button');
  onlineBtn.type = 'button';
  onlineBtn.className = 'ui-btn title-mode-btn';
  onlineBtn.dataset.testid = 'btn-mode-online';
  onlineBtn.innerHTML = `<span class="title-mode-label">Online Versus</span><span class="title-mode-sub">Room Code</span>`;
  onlineBtn.addEventListener('click', () => {
    callbacks.onUnlockAudio();
    callbacks.onOpenOnlineLobby?.();
  });
  titleMenu.appendChild(onlineBtn);
  titleMenu.appendChild(
    makeModeBtn('btn-mode-practice', 'Practice', 'Sandbox', 'practice'),
  );

  const utilRow = document.createElement('div');
  utilRow.className = 'title-utility-row';
  const controlsBtn = document.createElement('button');
  controlsBtn.type = 'button';
  controlsBtn.className = 'ui-btn ui-btn-ghost';
  controlsBtn.dataset.testid = 'btn-controls';
  controlsBtn.textContent = 'Controls';
  controlsBtn.addEventListener('click', () => {
    callbacks.onUnlockAudio();
    openControls();
  });
  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'ui-btn ui-btn-ghost';
  settingsBtn.dataset.testid = 'btn-settings';
  settingsBtn.textContent = 'Settings';
  settingsBtn.addEventListener('click', () => {
    callbacks.onUnlockAudio();
    openSettings();
  });
  utilRow.appendChild(controlsBtn);
  utilRow.appendChild(settingsBtn);
  titleMenu.appendChild(utilRow);

  titleHeader.appendChild(titleMenu);

  const titleFooter = document.createElement('div');
  titleFooter.className = 'title-footer';
  titleFooter.innerHTML = `
    <span>WASD · F/G/H/E/Q/R · Space/Shift</span>
    <span>Procedural WebGL &amp; Web Audio</span>
  `;

  titleEl.appendChild(titleHeader);
  titleEl.appendChild(titleFooter);

  // ==================== SELECT SCREEN ====================
  const selectEl = document.createElement('section');
  selectEl.className = 'select-screen ui-hidden';
  selectEl.dataset.testid = 'select-screen';

  const selectTop = document.createElement('div');
  selectTop.className = 'select-topbar';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'ui-btn ui-btn-ghost';
  backBtn.dataset.testid = 'btn-select-back';
  backBtn.textContent = '← Title';
  backBtn.addEventListener('click', () => {
    callbacks.onUnlockAudio();
    callbacks.onNavigate('TITLE');
  });

  const selectHeading = document.createElement('h2');
  selectHeading.className = 'select-heading';
  selectHeading.textContent = 'Choose Your Duel';

  const modeTabsWrap = document.createElement('div');
  modeTabsWrap.className = 'select-mode-tabs';
  const modeTabBtns = new Map<MatchMode, HTMLButtonElement>();
  const modeOrder: readonly MatchMode[] = ['vs_cpu', 'arcade', 'local_2p', 'practice'];
  for (const m of modeOrder) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-btn';
    btn.dataset.testid = `mode-tab-${m}`;
    btn.textContent = MODE_LABELS[m];
    btn.addEventListener('click', () => {
      callbacks.onUnlockAudio();
      selection.mode = m;
      if (m === 'arcade') {
        const s1 = ARCADE_LADDER[0];
        if (s1) {
          selection.p2 = s1.opponent;
          selection.arenaId = s1.arenaId;
          selection.difficulty = s1.difficulty;
        }
      }
      syncSelection();
    });
    modeTabsWrap.appendChild(btn);
    modeTabBtns.set(m, btn);
  }

  selectTop.appendChild(backBtn);
  selectTop.appendChild(selectHeading);
  selectTop.appendChild(modeTabsWrap);

  const selectBody = document.createElement('div');
  selectBody.className = 'select-body';

  // Left column: Fighters + Rival P2 grid + Arenas + Difficulty
  const leftCol = document.createElement('div');
  leftCol.className = 'select-col';

  const fighterPanel = document.createElement('div');
  fighterPanel.className = 'ui-panel select-panel';
  const fighterHead = document.createElement('div');
  fighterHead.className = 'select-section-head';
  const fighterTitle = document.createElement('h3');
  fighterTitle.className = 'select-section-title';
  fighterTitle.textContent = 'Mages';
  const slotTabs = document.createElement('div');
  slotTabs.className = 'select-slot-tabs';
  const slotP1Btn = document.createElement('button');
  slotP1Btn.type = 'button';
  slotP1Btn.className = 'ui-btn';
  slotP1Btn.dataset.testid = 'select-slot-p1';
  slotP1Btn.textContent = 'P1 Slot';
  slotP1Btn.addEventListener('click', () => {
    selection.activeSlot = 0;
    syncSelection();
  });
  const slotP2Btn = document.createElement('button');
  slotP2Btn.type = 'button';
  slotP2Btn.className = 'ui-btn';
  slotP2Btn.dataset.testid = 'select-slot-p2';
  slotP2Btn.textContent = 'P2 / Rival';
  slotP2Btn.addEventListener('click', () => {
    selection.activeSlot = 1;
    syncSelection();
  });
  slotTabs.appendChild(slotP1Btn);
  slotTabs.appendChild(slotP2Btn);
  fighterHead.appendChild(fighterTitle);
  fighterHead.appendChild(slotTabs);

  const fighterGrid = document.createElement('div');
  fighterGrid.className = 'fighter-grid';
  const fighterCards = new Map<FighterId, HTMLButtonElement>();
  for (const id of FIGHTER_IDS) {
    const cfg = ROSTER[id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ui-card';
    card.dataset.testid = `fighter-card-${id}`;
    card.innerHTML = `
      ${getFighterCrestSVG(id, cfg.palette.trim)}
      <span class="card-name">${cfg.name}</span>
      <span class="card-role">${cfg.archetype}</span>
    `;
    card.addEventListener('click', () => {
      callbacks.onUnlockAudio();
      if (selection.activeSlot === 0) {
        selection.p1 = id;
      } else {
        selection.p2 = id;
      }
      syncSelection();
    });
    fighterGrid.appendChild(card);
    fighterCards.set(id, card);
  }

  const p2Label = document.createElement('div');
  p2Label.className = 'select-section-title';
  p2Label.style.fontSize = '0.64rem';
  p2Label.textContent = 'Direct Rival Select (P2)';

  const p2Grid = document.createElement('div');
  p2Grid.className = 'p2-mini-grid';
  const p2Cards = new Map<FighterId, HTMLButtonElement>();
  for (const id of FIGHTER_IDS) {
    const cfg = ROSTER[id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ui-card';
    card.dataset.testid = `p2-fighter-card-${id}`;
    card.innerHTML = `
      ${getFighterCrestSVG(id, cfg.palette.accent)}
      <span class="card-name">${cfg.name}</span>
    `;
    card.addEventListener('click', () => {
      callbacks.onUnlockAudio();
      selection.p2 = id;
      syncSelection();
    });
    p2Grid.appendChild(card);
    p2Cards.set(id, card);
  }

  fighterPanel.appendChild(fighterHead);
  fighterPanel.appendChild(fighterGrid);
  fighterPanel.appendChild(p2Label);
  fighterPanel.appendChild(p2Grid);

  // Arena panel
  const arenaPanel = document.createElement('div');
  arenaPanel.className = 'ui-panel select-panel';
  const arenaTitle = document.createElement('h3');
  arenaTitle.className = 'select-section-title';
  arenaTitle.textContent = 'Arena';
  const arenaGrid = document.createElement('div');
  arenaGrid.className = 'arena-grid';
  const arenaCards = new Map<ArenaId, HTMLButtonElement>();
  for (const id of ARENA_IDS) {
    const cfg = ARENAS[id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ui-card arena-card';
    card.dataset.testid = `arena-card-${id}`;
    card.innerHTML = `
      <div class="arena-swatch" style="background: ${ARENA_SWATCHES[id]}"></div>
      <span class="card-name">${cfg.name}</span>
      <span class="card-role">${cfg.subtitle}</span>
    `;
    card.addEventListener('click', () => {
      callbacks.onUnlockAudio();
      selection.arenaId = id;
      syncSelection();
    });
    arenaGrid.appendChild(card);
    arenaCards.set(id, card);
  }
  arenaPanel.appendChild(arenaTitle);
  arenaPanel.appendChild(arenaGrid);

  // Difficulty panel
  const diffPanel = document.createElement('div');
  diffPanel.className = 'ui-panel select-panel';
  const diffTitle = document.createElement('h3');
  diffTitle.className = 'select-section-title';
  diffTitle.textContent = 'CPU Difficulty';
  const diffRow = document.createElement('div');
  diffRow.className = 'difficulty-row';
  const diffBtns = new Map<AIDifficulty, HTMLButtonElement>();
  for (const d of AI_DIFFICULTY_IDS) {
    const prof = AI_PROFILES[d];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-btn';
    btn.dataset.testid = `difficulty-${d}`;
    btn.textContent = prof.name;
    btn.addEventListener('click', () => {
      callbacks.onUnlockAudio();
      selection.difficulty = d;
      syncSelection();
    });
    diffRow.appendChild(btn);
    diffBtns.set(d, btn);
  }
  diffPanel.appendChild(diffTitle);
  diffPanel.appendChild(diffRow);

  leftCol.appendChild(fighterPanel);
  leftCol.appendChild(arenaPanel);
  leftCol.appendChild(diffPanel);

  // Right column: Matchup Summary & Arcade Ladder Preview
  const rightCol = document.createElement('div');
  rightCol.className = 'select-col';

  const summaryPanel = document.createElement('div');
  summaryPanel.className = 'ui-panel matchup-summary';

  const vsBlock = document.createElement('div');
  vsBlock.className = 'matchup-vs';

  const p1Side = document.createElement('div');
  p1Side.className = 'matchup-side p1';
  const p1CrestEl = document.createElement('div');
  p1CrestEl.className = 'matchup-diamond-frame p1';
  const p1Tag = document.createElement('span');
  p1Tag.className = 'matchup-label';
  p1Tag.textContent = 'Player 1';
  const p1NameEl = document.createElement('div');
  p1NameEl.className = 'matchup-name';
  p1NameEl.dataset.testid = 'selected-p1-name';
  const p1QuoteEl = document.createElement('div');
  p1QuoteEl.className = 'matchup-quote';
  const p1StatsEl = document.createElement('div');
  p1StatsEl.className = 'card-role tabular';
  p1Side.appendChild(p1CrestEl);
  p1Side.appendChild(p1Tag);
  p1Side.appendChild(p1NameEl);
  p1Side.appendChild(p1QuoteEl);
  p1Side.appendChild(p1StatsEl);

  const vsDivider = document.createElement('div');
  vsDivider.className = 'matchup-divider';
  vsDivider.textContent = 'VS';

  const p2Side = document.createElement('div');
  p2Side.className = 'matchup-side p2';
  const p2CrestEl = document.createElement('div');
  p2CrestEl.className = 'matchup-diamond-frame p2';
  const p2Tag = document.createElement('span');
  p2Tag.className = 'matchup-label';
  p2Tag.textContent = 'Rival';
  const p2NameEl = document.createElement('div');
  p2NameEl.className = 'matchup-name';
  p2NameEl.dataset.testid = 'selected-p2-name';
  const p2QuoteEl = document.createElement('div');
  p2QuoteEl.className = 'matchup-quote';
  const p2StatsEl = document.createElement('div');
  p2StatsEl.className = 'card-role tabular';
  p2Side.appendChild(p2CrestEl);
  p2Side.appendChild(p2Tag);
  p2Side.appendChild(p2NameEl);
  p2Side.appendChild(p2QuoteEl);
  p2Side.appendChild(p2StatsEl);

  vsBlock.appendChild(p1Side);
  vsBlock.appendChild(vsDivider);
  vsBlock.appendChild(p2Side);

  const ladderWrap = document.createElement('div');
  ladderWrap.className = 'arcade-ladder-strip';
  for (const st of ARCADE_LADDER) {
    const opp = ROSTER[st.opponent];
    const chip = document.createElement('span');
    chip.className = 'arcade-stage-chip';
    chip.innerHTML = `<strong>${st.stage}.</strong> ${opp.name}`;
    ladderWrap.appendChild(chip);
  }

  const arenaSummary = document.createElement('div');
  arenaSummary.className = 'select-arena-readout';
  arenaSummary.innerHTML = 'Arena: ';
  const arenaNameEl = document.createElement('strong');
  arenaNameEl.dataset.testid = 'selected-arena-name';
  arenaSummary.appendChild(arenaNameEl);

  const hair = document.createElement('div');
  hair.className = 'ui-hairline';

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.className = 'ui-btn ui-btn-primary';
  startBtn.style.width = '100%';
  startBtn.style.padding = '0.8rem 1.2rem';
  startBtn.style.fontSize = '0.96rem';
  startBtn.dataset.testid = 'btn-start-match';
  startBtn.textContent = 'Begin Duel';
  startBtn.addEventListener('click', () => {
    callbacks.onUnlockAudio();
    const cfg: MatchConfig = {
      mode: selection.mode,
      fighters: [selection.p1, selection.p2],
      arenaId: selection.arenaId,
      difficulty: selection.difficulty,
    };
    if (selection.mode === 'arcade') {
      const s1 = ARCADE_LADDER[0];
      if (s1) {
        cfg.fighters = [selection.p1, s1.opponent];
        cfg.arenaId = s1.arenaId;
        cfg.difficulty = s1.difficulty;
      }
    }
    callbacks.onStartMatch(cfg);
  });

  summaryPanel.appendChild(vsBlock);
  summaryPanel.appendChild(hair);
  summaryPanel.appendChild(ladderWrap);
  summaryPanel.appendChild(arenaSummary);
  summaryPanel.appendChild(startBtn);

  rightCol.appendChild(summaryPanel);

  selectBody.appendChild(leftCol);
  selectBody.appendChild(rightCol);

  const selectFooter = document.createElement('div');
  selectFooter.className = 'select-footer';
  selectFooter.innerHTML = `
    <span class="select-arena-readout">Tip: Hold <strong>F</strong> (or <strong>J</strong>) for Charged Beam · Tap <strong>E</strong> pre-hit for Perfect Parry · <strong>Q</strong> to Conceal/Unleash</span>
  `;

  selectEl.appendChild(selectTop);
  selectEl.appendChild(selectBody);
  selectEl.appendChild(selectFooter);

  // ==================== PAUSE OVERLAY ====================
  const pauseEl = document.createElement('div');
  pauseEl.className = 'ui-modal-backdrop ui-hidden';
  pauseEl.dataset.testid = 'pause-overlay';

  const pausePanel = document.createElement('div');
  pausePanel.className = 'ui-panel ui-modal';
  pausePanel.innerHTML = `<h2 class="ui-modal-title">Paused</h2><div class="ui-hairline"></div>`;
  const pauseActions = document.createElement('div');
  pauseActions.className = 'pause-actions';

  const makeBtn = (
    testId: string,
    label: string,
    cls: string,
    handler: () => void,
  ): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ui-btn ${cls}`.trim();
    b.dataset.testid = testId;
    b.textContent = label;
    b.addEventListener('click', handler);
    return b;
  };

  pauseActions.appendChild(
    makeBtn('btn-pause-resume', 'Resume', 'ui-btn-primary', () => callbacks.onTogglePause()),
  );
  pauseActions.appendChild(
    makeBtn('btn-pause-controls', 'Controls', '', () => openControls()),
  );
  pauseActions.appendChild(
    makeBtn('btn-pause-settings', 'Settings', '', () => openSettings()),
  );
  pauseActions.appendChild(
    makeBtn('btn-pause-restart', 'Restart Round', '', () => callbacks.onRestartRound()),
  );
  pauseActions.appendChild(
    makeBtn('btn-pause-select', 'Character Select', 'ui-btn-ghost', () =>
      callbacks.onReturnToSelect(),
    ),
  );
  pauseActions.appendChild(
    makeBtn('btn-pause-title', 'Title Screen', 'ui-btn-ghost', () =>
      callbacks.onReturnToTitle(),
    ),
  );
  pausePanel.appendChild(pauseActions);
  pauseEl.appendChild(pausePanel);

  // ==================== RESULTS OVERLAY ====================
  const resultsEl = document.createElement('div');
  resultsEl.className = 'ui-modal-backdrop ui-hidden';
  resultsEl.dataset.testid = 'results-overlay';

  const resultsPanel = document.createElement('div');
  resultsPanel.className = 'ui-panel ui-modal';
  const resultsWinnerEl = document.createElement('div');
  resultsWinnerEl.className = 'results-winner';
  resultsWinnerEl.dataset.testid = 'results-winner';
  resultsWinnerEl.textContent = 'Victory';
  const resultsMetaEl = document.createElement('div');
  resultsMetaEl.className = 'results-meta tabular';
  const resultsRule = document.createElement('div');
  resultsRule.className = 'ui-hairline';
  const resultsActions = document.createElement('div');
  resultsActions.className = 'results-actions';

  const nextStageBtn = makeBtn('btn-results-next-stage', 'Next Stage', 'ui-btn-primary', () =>
    callbacks.onNextArcadeStage(),
  );
  const retryStageBtn = makeBtn('btn-results-retry-stage', 'Retry Stage', 'ui-btn-primary', () =>
    callbacks.onRetryStage(),
  );
  const rematchBtn = makeBtn('btn-results-rematch', 'Rematch', 'ui-btn-primary', () =>
    callbacks.onRematch(),
  );
  const resultsSelectBtn = makeBtn('btn-results-select', 'Character Select', '', () =>
    callbacks.onReturnToSelect(),
  );
  const resultsTitleBtn = makeBtn('btn-results-title', 'Title Screen', 'ui-btn-ghost', () =>
    callbacks.onReturnToTitle(),
  );

  resultsActions.appendChild(nextStageBtn);
  resultsActions.appendChild(retryStageBtn);
  resultsActions.appendChild(rematchBtn);
  resultsActions.appendChild(resultsSelectBtn);
  resultsActions.appendChild(resultsTitleBtn);

  resultsPanel.appendChild(resultsWinnerEl);
  resultsPanel.appendChild(resultsMetaEl);
  resultsPanel.appendChild(resultsRule);
  resultsPanel.appendChild(resultsActions);
  resultsEl.appendChild(resultsPanel);

  // ==================== CONTROLS MODAL ====================
  const controlsModalEl = document.createElement('div');
  controlsModalEl.className = 'ui-modal-backdrop ui-hidden';
  controlsModalEl.dataset.testid = 'controls-modal';

  const controlsPanel = document.createElement('div');
  controlsPanel.className = 'ui-panel ui-modal ui-modal-wide';
  controlsPanel.innerHTML = `<h2 class="ui-modal-title">Controls Cheat Sheet</h2>`;
  const controlsScroll = document.createElement('div');
  controlsScroll.className = 'controls-scroll';
  const table = document.createElement('table');
  table.className = 'controls-table';
  table.innerHTML = `
    <thead>
      <tr><th>Action</th><th>Player 1</th><th>Player 2 (Local 2P)</th><th>1P Alias</th><th>Notes</th></tr>
    </thead>
    <tbody>
      ${CONTROL_BINDINGS.map(
        (b) => `<tr>
          <td>${b.action}</td>
          <td><span class="key-badge">${b.p1}</span></td>
          <td><span class="key-badge">${b.p2}</span></td>
          <td>${b.alias1p === '—' ? '—' : `<span class="key-badge">${b.alias1p}</span>`}</td>
          <td>${b.notes}</td>
        </tr>`,
      ).join('')}
    </tbody>
  `;
  controlsScroll.appendChild(table);
  const controlsFoot = document.createElement('div');
  controlsFoot.className = 'modal-footer-row';
  const controlsCloseBtn = makeBtn('btn-controls-close', 'Close', 'ui-btn-primary', () =>
    closeControls(),
  );
  controlsFoot.appendChild(controlsCloseBtn);
  controlsPanel.appendChild(controlsScroll);
  controlsPanel.appendChild(controlsFoot);
  controlsModalEl.appendChild(controlsPanel);

  // ==================== SETTINGS MODAL ====================
  const settingsModalEl = document.createElement('div');
  settingsModalEl.className = 'ui-modal-backdrop ui-hidden';
  settingsModalEl.dataset.testid = 'settings-modal';

  const settingsPanel = document.createElement('div');
  settingsPanel.className = 'ui-panel ui-modal';
  const settingsTitleEl = document.createElement('h2');
  settingsTitleEl.className = 'ui-modal-title';
  settingsTitleEl.textContent = 'Settings';
  settingsTitleEl.style.cursor = 'default';
  const settingsHairline = document.createElement('div');
  settingsHairline.className = 'ui-hairline';
  settingsPanel.appendChild(settingsTitleEl);
  settingsPanel.appendChild(settingsHairline);

  const grid = document.createElement('div');
  grid.className = 'settings-grid';

  const makeRange = (
    testId: string,
    label: string,
    onChange: (v: number) => void,
  ) => {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const lab = document.createElement('label');
    lab.className = 'setting-label tabular';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = label;
    const valSpan = document.createElement('span');
    valSpan.textContent = '75%';
    lab.appendChild(nameSpan);
    lab.appendChild(valSpan);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    input.className = 'setting-range';
    input.dataset.testid = testId;
    input.addEventListener('input', () => {
      const pctNum = Number(input.value);
      valSpan.textContent = `${pctNum}%`;
      onChange(Math.max(0, Math.min(1, pctNum / 100)));
    });
    row.appendChild(lab);
    row.appendChild(input);
    return { row, input, valSpan };
  };

  const makeToggle = (
    testId: string,
    label: string,
    onChange: (v: boolean) => void,
  ) => {
    const row = document.createElement('label');
    row.className = 'setting-row setting-row-inline';
    const span = document.createElement('span');
    span.textContent = label;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'setting-checkbox';
    input.dataset.testid = testId;
    input.addEventListener('change', () => onChange(input.checked));
    row.appendChild(span);
    row.appendChild(input);
    return { row, input };
  };

  const makeSelect = <T extends string>(
    testId: string,
    label: string,
    options: readonly { value: T; label: string }[],
    onChange: (v: T) => void,
  ) => {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const span = document.createElement('span');
    span.textContent = label;
    const select = document.createElement('select');
    select.className = 'setting-select';
    select.dataset.testid = testId;
    for (const opt of options) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      select.appendChild(o);
    }
    select.addEventListener('change', () => onChange(select.value as T));
    row.appendChild(span);
    row.appendChild(select);
    return { row, select };
  };

  const masterVol = makeRange('settings-master-volume', 'Master Volume', (v) =>
    callbacks.onUpdateSettings({ masterVolume: v }),
  );
  const sfxVol = makeRange('settings-sfx-volume', 'SFX Volume', (v) =>
    callbacks.onUpdateSettings({ sfxVolume: v }),
  );
  const musicVol = makeRange('settings-music-volume', 'Music Volume', (v) =>
    callbacks.onUpdateSettings({ musicVolume: v }),
  );
  const muteToggle = makeToggle('settings-mute', 'Mute All Audio', (v) =>
    callbacks.onUpdateSettings({ muted: v }),
  );
  const qualitySel = makeSelect<QualityPreference>(
    'settings-quality',
    'Graphics Quality',
    [
      { value: 'auto', label: 'Auto' },
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
    ],
    (v) => callbacks.onUpdateSettings({ quality: v }),
  );
  const cameraSel = makeSelect<CameraMode>(
    'settings-camera-mode',
    'Camera Mode',
    [
      { value: 'dynamic', label: 'Dynamic Duel' },
      { value: 'over_shoulder', label: 'Over Shoulder' },
      { value: 'side_bias', label: 'Side Bias 2.5D' },
    ],
    (v) => callbacks.onUpdateSettings({ cameraMode: v }),
  );
  const bloomToggle = makeToggle('settings-bloom', 'Bloom Post-FX', (v) =>
    callbacks.onUpdateSettings({ bloomEnabled: v }),
  );
  const dmgToggle = makeToggle('settings-damage-numbers', 'Damage Numbers', (v) =>
    callbacks.onUpdateSettings({ showDamageNumbers: v }),
  );
  const fettyToggle = makeToggle('settings-fetty-wap', 'Fetty Wap Mode (1738)', (v) =>
    callbacks.onUpdateSettings({ fettyWapMode: v }),
  );
  fettyToggle.row.classList.add('ui-hidden');
  fettyToggle.row.style.color = '#f3d37a';

  let secretClicks = 0;
  let secretTimer: number | null = null;
  let secretRevealed = false;
  settingsTitleEl.addEventListener('click', () => {
    secretClicks += 1;
    if (secretTimer !== null) window.clearTimeout(secretTimer);
    if (secretClicks >= 3) {
      secretRevealed = true;
      secretClicks = 0;
      fettyToggle.row.classList.remove('ui-hidden');
      return;
    }
    secretTimer = window.setTimeout(() => {
      secretClicks = 0;
      secretTimer = null;
    }, 900);
  });

  grid.appendChild(masterVol.row);
  grid.appendChild(sfxVol.row);
  grid.appendChild(musicVol.row);
  grid.appendChild(muteToggle.row);
  grid.appendChild(qualitySel.row);
  grid.appendChild(cameraSel.row);
  grid.appendChild(bloomToggle.row);
  grid.appendChild(dmgToggle.row);
  grid.appendChild(fettyToggle.row);

  const settingsFoot = document.createElement('div');
  settingsFoot.className = 'modal-footer-row';
  const resetSettingsBtn = makeBtn(
    'btn-settings-reset',
    'Reset Defaults',
    'ui-btn-ghost',
    () => callbacks.onResetSettings(),
  );
  const settingsCloseBtn = makeBtn('btn-settings-close', 'Close', 'ui-btn-primary', () =>
    closeSettings(),
  );
  settingsFoot.appendChild(resetSettingsBtn);
  settingsFoot.appendChild(settingsCloseBtn);

  settingsPanel.appendChild(grid);
  settingsPanel.appendChild(settingsFoot);
  settingsModalEl.appendChild(settingsPanel);

  const openControls = (): void => {
    settingsModalEl.classList.add('ui-hidden');
    controlsModalEl.classList.remove('ui-hidden');
  };

  const closeControls = (): void => {
    controlsModalEl.classList.add('ui-hidden');
  };

  const openSettings = (): void => {
    controlsModalEl.classList.add('ui-hidden');
    settingsModalEl.classList.remove('ui-hidden');
  };

  const closeSettings = (): void => {
    settingsModalEl.classList.add('ui-hidden');
  };

  const syncSelection = (forcedMode?: MatchMode): void => {
    if (forcedMode) {
      selection.mode = forcedMode;
    }

    modeTabBtns.forEach((btn, m) => {
      const active = selection.mode === m;
      btn.classList.toggle('ui-btn-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    slotP1Btn.classList.toggle('ui-btn-active', selection.activeSlot === 0);
    slotP1Btn.setAttribute('aria-pressed', selection.activeSlot === 0 ? 'true' : 'false');
    slotP2Btn.classList.toggle('ui-btn-active', selection.activeSlot === 1);
    slotP2Btn.setAttribute('aria-pressed', selection.activeSlot === 1 ? 'true' : 'false');

    const activeFighter = selection.activeSlot === 0 ? selection.p1 : selection.p2;
    fighterCards.forEach((card, id) => {
      const selected = activeFighter === id;
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');
      card.dataset.selected = selected ? 'true' : 'false';
    });

    p2Cards.forEach((card, id) => {
      const selected = selection.p2 === id;
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');
      card.dataset.selected = selected ? 'true' : 'false';
    });

    arenaCards.forEach((card, id) => {
      const selected = selection.arenaId === id;
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');
      card.dataset.selected = selected ? 'true' : 'false';
    });

    diffBtns.forEach((btn, d) => {
      const selected = selection.difficulty === d;
      btn.classList.toggle('ui-btn-active', selected);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });

    const p1Cfg = ROSTER[selection.p1];
    const p2Cfg = ROSTER[selection.p2];
    const arenaCfg = ARENAS[selection.arenaId];

    p1CrestEl.innerHTML = getFighterCrestSVG(selection.p1, p1Cfg.palette.trim);
    p1NameEl.textContent = p1Cfg.name;
    p1QuoteEl.textContent = `"${p1Cfg.quote}"`;
    p1StatsEl.textContent = `HP ${p1Cfg.maxHp} · MP ${p1Cfg.maxMana} · BRR ${p1Cfg.barrierIntegrity}`;

    p2CrestEl.innerHTML = getFighterCrestSVG(selection.p2, p2Cfg.palette.accent);
    p2Tag.textContent =
      selection.mode === 'local_2p'
        ? 'Player 2'
        : selection.mode === 'practice'
          ? 'Training Dummy'
          : selection.mode === 'arcade'
            ? 'Stage 1 Rival'
            : `CPU · ${AI_PROFILES[selection.difficulty].name}`;
    p2NameEl.textContent = p2Cfg.name;
    p2QuoteEl.textContent = `"${p2Cfg.quote}"`;
    p2StatsEl.textContent = `HP ${p2Cfg.maxHp} · MP ${p2Cfg.maxMana} · BRR ${p2Cfg.barrierIntegrity}`;

    arenaNameEl.textContent = arenaCfg.name;
    ladderWrap.classList.toggle('ui-hidden', selection.mode !== 'arcade');
    diffPanel.classList.toggle('ui-hidden', selection.mode === 'local_2p');
    startBtn.textContent =
      selection.mode === 'practice'
        ? 'Enter Sandbox'
        : selection.mode === 'arcade'
          ? 'Begin Journey'
          : 'Begin Duel';
  };

  syncSelection();

  return {
    titleEl,
    selectEl,
    pauseEl,
    resultsEl,
    controlsModalEl,
    settingsModalEl,

    syncSelection,

    syncPause(): void {
      // Reserved for mode-specific pause display polish.
    },

    syncResults(snapshot: UIStateSnapshot): void {
      const winnerSlot = snapshot.winner;
      if (winnerSlot === 'draw' || winnerSlot === null) {
        resultsWinnerEl.textContent = 'Draw';
      } else {
        resultsWinnerEl.textContent = `${snapshot.fighters[winnerSlot].name} Wins`;
      }

      if (snapshot.mode === 'arcade') {
        resultsMetaEl.textContent = `Stage ${snapshot.arcadeStage}/${snapshot.arcadeTotalStages} · Score ${snapshot.arcadeScore} · Rank ${snapshot.arcadeRank}`;
        const p1Won = winnerSlot === 0;
        const hasNext = snapshot.arcadeStage < snapshot.arcadeTotalStages;
        nextStageBtn.classList.toggle('ui-hidden', !(p1Won && hasNext));
        retryStageBtn.classList.toggle('ui-hidden', p1Won);
        rematchBtn.classList.toggle('ui-hidden', !(p1Won && !hasNext));
      } else {
        resultsMetaEl.textContent = `Final Score ${snapshot.fighters[0].roundWins} – ${snapshot.fighters[1].roundWins}`;
        nextStageBtn.classList.add('ui-hidden');
        retryStageBtn.classList.add('ui-hidden');
        rematchBtn.classList.remove('ui-hidden');
      }
    },

    syncSettings(settings: UserSettings): void {
      const m = Math.round(settings.masterVolume * 100);
      const s = Math.round(settings.sfxVolume * 100);
      const mu = Math.round(settings.musicVolume * 100);
      masterVol.input.value = String(m);
      masterVol.valSpan.textContent = `${m}%`;
      sfxVol.input.value = String(s);
      sfxVol.valSpan.textContent = `${s}%`;
      musicVol.input.value = String(mu);
      musicVol.valSpan.textContent = `${mu}%`;
      muteToggle.input.checked = settings.muted;
      qualitySel.select.value = settings.quality;
      cameraSel.select.value = settings.cameraMode;
      bloomToggle.input.checked = settings.bloomEnabled;
      dmgToggle.input.checked = settings.showDamageNumbers;
      fettyToggle.input.checked = settings.fettyWapMode;
      if (settings.fettyWapMode || secretRevealed) {
        fettyToggle.row.classList.remove('ui-hidden');
      }
    },

    setVisibleScreen(
      screen: 'TITLE' | 'SELECT' | 'NONE',
      paused: boolean,
      showResults: boolean,
    ): void {
      titleEl.classList.toggle('ui-hidden', screen !== 'TITLE');
      selectEl.classList.toggle('ui-hidden', screen !== 'SELECT');
      pauseEl.classList.toggle('ui-hidden', !paused);
      resultsEl.classList.toggle('ui-hidden', !showResults);
    },

    openControls,
    closeControls,
    openSettings,
    closeSettings,

    isModalOpen(): boolean {
      return (
        !controlsModalEl.classList.contains('ui-hidden') ||
        !settingsModalEl.classList.contains('ui-hidden')
      );
    },

    closeTopModal(): boolean {
      if (!settingsModalEl.classList.contains('ui-hidden')) {
        closeSettings();
        return true;
      }
      if (!controlsModalEl.classList.contains('ui-hidden')) {
        closeControls();
        return true;
      }
      return false;
    },

    dispose(): void {
      titleEl.remove();
      selectEl.remove();
      pauseEl.remove();
      resultsEl.remove();
      controlsModalEl.remove();
      settingsModalEl.remove();
    },
  };
}
