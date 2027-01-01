import type { FighterSnap, UICallbacks, UIStateSnapshot, UserSettings } from '../contracts';
import type { FighterId, TrainingDummyBehavior } from '../sim/types';
import { getAuraRingSVG, getFighterCrestSVG } from './crests';

const DUMMY_BEHAVIORS: readonly { id: TrainingDummyBehavior; label: string }[] = [
  { id: 'stand', label: 'Stand' },
  { id: 'guard', label: 'Guard' },
  { id: 'evade', label: 'Evade' },
  { id: 'counter', label: 'Counter' },
  { id: 'conceal', label: 'Conceal' },
  { id: 'unleash', label: 'Unleash' },
];

interface FighterHudRefs {
  panel: HTMLElement;
  crest: HTMLElement;
  currentFighterId: FighterId | null;
  name: HTMLElement;
  hpReadout: HTMLElement;
  hpFill: HTMLElement;
  hpGhost: HTMLElement;
  manaFill: HTMLElement;
  stanceBadge: HTMLElement;
  stanceLabel: HTMLElement;
  barrierFill: HTMLElement;
  barrierVal: HTMLElement;
  resFill: HTMLElement;
  resVal: HTMLElement;
  pipEls: [HTMLElement, HTMLElement];
  cdHeavy: HTMLElement;
  cdSpecial: HTMLElement;
  cdDash: HTMLElement;
  comboWrap: HTMLElement;
  comboCount: HTMLElement;
  comboMeta: HTMLElement;
  bottomCluster: HTMLElement;
}

export interface HudView {
  element: HTMLElement;
  update(snapshot: UIStateSnapshot, settings: UserSettings): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

function pct(value: number, max: number): string {
  if (!Number.isFinite(max) || max <= 0) return '0%';
  const ratio = Math.max(0, Math.min(1, value / max));
  return `${(ratio * 100).toFixed(2)}%`;
}

function stanceText(stance: FighterSnap['stance']): string {
  if (stance === 'conceal') return 'CONCEALED';
  if (stance === 'unleash') return 'UNLEASHED';
  return 'STEADY';
}

export function createHudView(callbacks: UICallbacks): HudView {
  const root = document.createElement('div');
  root.className = 'hud-root ui-hidden';
  root.dataset.testid = 'hud-root';

  const makeFighterCluster = (slot: 0 | 1): FighterHudRefs => {
    const num = slot === 0 ? 'p1' : 'p2';
    const panel = document.createElement('section');
    panel.className = `hud-fighter hud-${num}`;
    panel.dataset.testid = `hud-${num}`;

    const head = document.createElement('div');
    head.className = 'hud-fighter-head';

    const crest = document.createElement('div');
    crest.className = 'hud-crest';

    const nameBlock = document.createElement('div');
    nameBlock.className = 'hud-name-block';

    const name = document.createElement('div');
    name.className = 'hud-fighter-name';
    name.dataset.testid = `hud-${num}-name`;
    name.textContent = slot === 0 ? 'Frieren' : 'Aura';

    const pipsWrap = document.createElement('div');
    pipsWrap.className = 'hud-round-pips';
    const pip0 = document.createElement('span');
    pip0.className = 'hud-pip';
    const pip1 = document.createElement('span');
    pip1.className = 'hud-pip';
    pipsWrap.appendChild(pip0);
    pipsWrap.appendChild(pip1);

    nameBlock.appendChild(name);
    nameBlock.appendChild(pipsWrap);

    const hpReadout = document.createElement('div');
    hpReadout.className = 'hud-hp-readout tabular';
    hpReadout.textContent = '1000';

    head.appendChild(crest);
    head.appendChild(nameBlock);
    head.appendChild(hpReadout);

    // HP bar with trailing white ghost drain
    const hpTrack = document.createElement('div');
    hpTrack.className = 'bar-track bar-hp-track';
    const hpGhost = document.createElement('div');
    hpGhost.className = 'bar-ghost';
    hpGhost.style.width = '100%';
    const hpFill = document.createElement('div');
    hpFill.className = 'bar-fill bar-hp-fill';
    hpFill.dataset.testid = `hud-${num}-hp`;
    hpFill.style.width = '100%';
    hpTrack.appendChild(hpGhost);
    hpTrack.appendChild(hpFill);

    // Mana bar + dynamic aura stance badge
    const manaRow = document.createElement('div');
    manaRow.className = 'hud-mana-row';
    const manaTrack = document.createElement('div');
    manaTrack.className = 'bar-track bar-mana-track';
    const manaFill = document.createElement('div');
    manaFill.className = 'bar-fill bar-mana-fill';
    manaFill.dataset.testid = `hud-${num}-mana`;
    manaFill.style.width = '100%';
    manaTrack.appendChild(manaFill);

    const stanceBadge = document.createElement('span');
    stanceBadge.className = 'stance-badge';
    stanceBadge.dataset.testid = `hud-${num}-stance`;
    stanceBadge.innerHTML = getAuraRingSVG();
    const stanceLabel = document.createElement('span');
    stanceLabel.textContent = 'STEADY';
    stanceBadge.appendChild(stanceLabel);

    manaRow.appendChild(manaTrack);
    manaRow.appendChild(stanceBadge);

    // Barrier & Resonance gauges
    const subGauges = document.createElement('div');
    subGauges.className = 'hud-sub-gauges';

    const barrierBox = document.createElement('div');
    barrierBox.className = 'sub-gauge';
    const barrierLab = document.createElement('div');
    barrierLab.className = 'sub-gauge-label tabular';
    barrierLab.innerHTML = '<span>Barrier</span>';
    const barrierVal = document.createElement('span');
    barrierVal.textContent = '100%';
    barrierLab.appendChild(barrierVal);
    const barrierTrack = document.createElement('div');
    barrierTrack.className = 'bar-track bar-barrier-track';
    const barrierFill = document.createElement('div');
    barrierFill.className = 'bar-fill bar-barrier-fill';
    barrierFill.dataset.testid = `hud-${num}-barrier`;
    barrierFill.style.width = '100%';
    barrierTrack.appendChild(barrierFill);
    barrierBox.appendChild(barrierLab);
    barrierBox.appendChild(barrierTrack);

    const resBox = document.createElement('div');
    resBox.className = 'sub-gauge';
    const resLab = document.createElement('div');
    resLab.className = 'sub-gauge-label tabular';
    resLab.innerHTML = '<span>Resonance</span>';
    const resVal = document.createElement('span');
    resVal.textContent = '0%';
    resLab.appendChild(resVal);
    const resTrack = document.createElement('div');
    resTrack.className = 'bar-track bar-res-track';
    const resFill = document.createElement('div');
    resFill.className = 'bar-fill bar-res-fill';
    resFill.dataset.testid = `hud-${num}-resonance`;
    resFill.style.width = '0%';
    resTrack.appendChild(resFill);
    resBox.appendChild(resLab);
    resBox.appendChild(resTrack);

    subGauges.appendChild(barrierBox);

    // Cooldown mini-pips
    const cdRow = document.createElement('div');
    cdRow.className = 'hud-cooldowns tabular';
    const cdHeavy = document.createElement('span');
    cdHeavy.className = 'cd-pip';
    cdHeavy.textContent = slot === 0 ? 'G Heavy' : 'K Heavy';
    const cdSpecial = document.createElement('span');
    cdSpecial.className = 'cd-pip';
    cdSpecial.textContent = slot === 0 ? 'H Spec' : 'L Spec';
    const cdDash = document.createElement('span');
    cdDash.className = 'cd-pip';
    cdDash.textContent = slot === 0 ? 'Shift Dash' : 'RShift Dash';
    cdRow.appendChild(cdHeavy);
    cdRow.appendChild(cdSpecial);
    cdRow.appendChild(cdDash);

    panel.appendChild(head);
    panel.appendChild(hpTrack);
    panel.appendChild(manaRow);
    panel.appendChild(subGauges);

    // Bottom corner cluster (SFV-inspired CA/Burst gauge + cooldown pills)
    const bottomCluster = document.createElement('div');
    bottomCluster.className = `hud-bottom-cluster hud-bottom-${num}`;
    const burstCap = document.createElement('span');
    burstCap.className = 'hud-burst-cap';
    burstCap.textContent = 'BURST';
    const resRow = document.createElement('div');
    resRow.className = 'hud-res-row';
    if (slot === 0) {
      resRow.appendChild(resBox);
      resRow.appendChild(burstCap);
    } else {
      resRow.appendChild(burstCap);
      resRow.appendChild(resBox);
    }
    bottomCluster.appendChild(cdRow);
    bottomCluster.appendChild(resRow);

    // Combo badge (side cluster)
    const comboWrap = document.createElement('div');
    comboWrap.className = `combo-badge ${num} ui-hidden`;
    const comboCount = document.createElement('div');
    comboCount.className = 'combo-count tabular';
    comboCount.textContent = '0 HITS';
    const comboMeta = document.createElement('div');
    comboMeta.className = 'combo-meta tabular';
    comboMeta.textContent = '100%';
    comboWrap.appendChild(comboCount);
    comboWrap.appendChild(comboMeta);

    return {
      panel,
      crest,
      currentFighterId: null,
      name,
      hpReadout,
      hpFill,
      hpGhost,
      manaFill,
      stanceBadge,
      stanceLabel,
      barrierFill,
      barrierVal,
      resFill,
      resVal,
      pipEls: [pip0, pip1],
      cdHeavy,
      cdSpecial,
      cdDash,
      comboWrap,
      comboCount,
      comboMeta,
      bottomCluster,
    };
  };

  // Top bar
  const topBar = document.createElement('div');
  topBar.className = 'hud-top';

  const p1Refs = makeFighterCluster(0);
  const p2Refs = makeFighterCluster(1);

  const centerCol = document.createElement('div');
  centerCol.className = 'hud-center';

  const timerBox = document.createElement('div');
  timerBox.className = 'hud-timer-box';
  const timerEl = document.createElement('div');
  timerEl.className = 'hud-timer tabular';
  timerEl.dataset.testid = 'hud-timer';
  timerEl.textContent = '99';

  const stageBadge = document.createElement('div');
  stageBadge.className = 'hud-stage-badge tabular';
  stageBadge.dataset.testid = 'hud-stage-badge';
  stageBadge.textContent = 'ROUND 1';

  timerBox.appendChild(timerEl);
  timerBox.appendChild(stageBadge);

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'ui-btn btn-hud-pause';
  pauseBtn.dataset.testid = 'btn-hud-pause';
  pauseBtn.textContent = 'Pause';
  const onPauseClick = (): void => callbacks.onTogglePause();
  pauseBtn.addEventListener('click', onPauseClick);

  centerCol.appendChild(timerBox);
  centerCol.appendChild(pauseBtn);

  topBar.appendChild(p1Refs.panel);
  topBar.appendChild(centerCol);
  topBar.appendChild(p2Refs.panel);

  // Beam clash bar
  const clashWrap = document.createElement('div');
  clashWrap.className = 'clash-bar-wrap ui-hidden';
  clashWrap.dataset.testid = 'clash-bar';
  const clashPrompt = document.createElement('div');
  clashPrompt.className = 'clash-prompt';
  clashPrompt.textContent = 'MASH ATTACK!';
  const clashTrack = document.createElement('div');
  clashTrack.className = 'clash-track';
  const clashFillP1 = document.createElement('div');
  clashFillP1.className = 'clash-fill-p1';
  const clashFillP2 = document.createElement('div');
  clashFillP2.className = 'clash-fill-p2';
  const clashSpark = document.createElement('div');
  clashSpark.className = 'clash-spark';
  clashTrack.appendChild(clashFillP1);
  clashTrack.appendChild(clashFillP2);
  clashTrack.appendChild(clashSpark);
  clashWrap.appendChild(clashPrompt);
  clashWrap.appendChild(clashTrack);

  // Callout & Cut-in banner
  const calloutEl = document.createElement('div');
  calloutEl.className = 'hud-callout ui-hidden';
  calloutEl.dataset.testid = 'hud-callout';

  const cutInEl = document.createElement('div');
  cutInEl.className = 'cutin-banner ui-hidden';
  const cutInKicker = document.createElement('div');
  cutInKicker.className = 'cutin-kicker';
  cutInKicker.textContent = 'Grimoire Burst';
  const cutInSpell = document.createElement('div');
  cutInSpell.className = 'cutin-spell';
  cutInEl.appendChild(cutInKicker);
  cutInEl.appendChild(cutInSpell);

  // Damage popups container
  const popupsEl = document.createElement('div');
  popupsEl.className = 'damage-popups';
  const seenPopupIds = new Set<number>();

  // Mid row for combo badges
  const midRow = document.createElement('div');
  midRow.className = 'hud-mid';
  midRow.appendChild(p1Refs.comboWrap);
  midRow.appendChild(p2Refs.comboWrap);

  // Practice Panel
  const practicePanel = document.createElement('aside');
  practicePanel.className = 'practice-panel ui-hidden';
  practicePanel.dataset.testid = 'practice-panel';

  const practiceHead = document.createElement('div');
  practiceHead.className = 'practice-head';
  const practiceTitle = document.createElement('span');
  practiceTitle.className = 'practice-title';
  practiceTitle.textContent = 'Training Sandbox';
  const practiceResetBtn = document.createElement('button');
  practiceResetBtn.type = 'button';
  practiceResetBtn.className = 'ui-btn';
  practiceResetBtn.style.padding = '0.2rem 0.55rem';
  practiceResetBtn.style.fontSize = '0.6rem';
  practiceResetBtn.dataset.testid = 'practice-btn-reset';
  practiceResetBtn.textContent = 'Reset (Bksp)';
  practiceResetBtn.addEventListener('click', () => callbacks.onPracticeReset());
  practiceHead.appendChild(practiceTitle);
  practiceHead.appendChild(practiceResetBtn);

  const makeCheck = (testId: string, labelText: string, onToggle: (checked: boolean) => void) => {
    const label = document.createElement('label');
    label.className = 'practice-check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.testid = testId;
    input.addEventListener('change', () => onToggle(input.checked));
    const span = document.createElement('span');
    span.textContent = labelText;
    label.appendChild(input);
    label.appendChild(span);
    return { label, input };
  };

  const toggleGrid = document.createElement('div');
  toggleGrid.className = 'practice-toggles';
  const infHp = makeCheck('practice-toggle-inf-hp', 'Infinite HP', (v) =>
    callbacks.onUpdateTraining({ infiniteHp: v }),
  );
  const infMana = makeCheck('practice-toggle-inf-mana', 'Infinite Mana', (v) =>
    callbacks.onUpdateTraining({ infiniteMana: v }),
  );
  const infUlt = makeCheck('practice-toggle-inf-ult', 'Full Ult', (v) =>
    callbacks.onUpdateTraining({ infiniteUlt: v }),
  );
  const hitboxes = makeCheck('practice-toggle-hitboxes', 'Hitboxes', (v) => {
    callbacks.onUpdateTraining({ showHitboxes: v });
    callbacks.onUpdateSettings({ showHitboxes: v });
  });
  toggleGrid.appendChild(infHp.label);
  toggleGrid.appendChild(infMana.label);
  toggleGrid.appendChild(infUlt.label);
  toggleGrid.appendChild(hitboxes.label);

  const dummyRow = document.createElement('div');
  dummyRow.className = 'practice-dummy-row';
  const dummyBtns = new Map<TrainingDummyBehavior, HTMLButtonElement>();
  for (let i = 0; i < DUMMY_BEHAVIORS.length; i += 1) {
    const spec = DUMMY_BEHAVIORS[i];
    if (!spec) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-btn';
    btn.dataset.testid = `practice-dummy-${spec.id}`;
    btn.textContent = spec.label;
    btn.addEventListener('click', () => callbacks.onSetDummyBehavior(spec.id));
    dummyRow.appendChild(btn);
    dummyBtns.set(spec.id, btn);
  }

  const telemetryLine = document.createElement('div');
  telemetryLine.className = 'practice-telemetry tabular';
  const telDps = document.createElement('span');
  telDps.textContent = 'DPS 0';
  const telCombo = document.createElement('span');
  telCombo.textContent = 'CMB 0';
  const telFrame = document.createElement('span');
  telFrame.textContent = 'S/A/R —';
  telemetryLine.appendChild(telDps);
  telemetryLine.appendChild(telCombo);
  telemetryLine.appendChild(telFrame);

  practicePanel.appendChild(practiceHead);
  practicePanel.appendChild(toggleGrid);
  practicePanel.appendChild(dummyRow);
  practicePanel.appendChild(telemetryLine);

  // Bottom bar (SFV-inspired corner Burst/Resonance gauges)
  const bottomBar = document.createElement('div');
  bottomBar.className = 'hud-bottom';
  bottomBar.appendChild(p1Refs.bottomCluster);
  bottomBar.appendChild(p2Refs.bottomCluster);

  root.appendChild(topBar);
  root.appendChild(clashWrap);
  root.appendChild(calloutEl);
  root.appendChild(cutInEl);
  root.appendChild(popupsEl);
  root.appendChild(midRow);
  root.appendChild(bottomBar);
  root.appendChild(practicePanel);

  const updateFighter = (
    refs: FighterHudRefs,
    f: FighterSnap,
    snapshot: UIStateSnapshot,
  ): void => {
    if (refs.currentFighterId !== f.id) {
      refs.currentFighterId = f.id;
      refs.crest.innerHTML = getFighterCrestSVG(f.id);
    }
    refs.name.textContent = f.name;
    refs.hpReadout.textContent = String(Math.max(0, Math.round(f.hp)));

    refs.hpFill.style.width = pct(f.hp, f.maxHp);
    refs.hpFill.dataset.value = String(Math.round(f.hp));
    refs.hpGhost.style.width = pct(Math.max(f.hp, f.ghostHp), f.maxHp);

    // Conceal masks opponent's visible mana in non-practice modes
    const hideTrueMana =
      f.stance === 'conceal' &&
      snapshot.mode !== 'practice' &&
      (snapshot.mode === 'local_2p' || f.slot === 1);
    const shownMana = hideTrueMana ? f.displayedMana : f.mana;
    refs.manaFill.style.width = pct(shownMana, f.maxMana);
    refs.manaFill.dataset.displayedMana = String(Math.round(f.displayedMana));
    refs.manaFill.classList.toggle('concealed', f.stance === 'conceal');
    refs.manaFill.classList.toggle('unleashed', f.stance === 'unleash');

    refs.stanceLabel.textContent = stanceText(f.stance);
    refs.stanceBadge.classList.toggle('stance-conceal', f.stance === 'conceal');
    refs.stanceBadge.classList.toggle('stance-unleash', f.stance === 'unleash');

    refs.barrierFill.style.width = pct(f.barrier, f.maxBarrier);
    refs.barrierFill.classList.toggle('broken', f.barrierBroken);
    refs.barrierVal.textContent = f.barrierBroken
      ? 'BRK'
      : `${Math.round((f.barrier / Math.max(1, f.maxBarrier)) * 100)}%`;

    const resPct = Math.round((f.resonance / Math.max(1, f.maxResonance)) * 100);
    refs.resFill.style.width = pct(f.resonance, f.maxResonance);
    refs.resFill.classList.toggle('ready', resPct >= 100);
    refs.bottomCluster.classList.toggle('ready', resPct >= 100);
    refs.resVal.textContent = resPct >= 100 ? 'READY' : `${resPct}%`;

    refs.pipEls[0].classList.toggle('won', f.roundWins >= 1);
    refs.pipEls[1].classList.toggle('won', f.roundWins >= 2);

    const hKey = f.slot === 0 ? 'G' : 'K';
    const sKey = f.slot === 0 ? 'H' : 'L';
    const dKey = f.slot === 0 ? 'Shift' : 'RSh';
    refs.cdHeavy.textContent =
      f.cooldowns.heavy > 0 ? `${hKey} ${(f.cooldowns.heavy / 60).toFixed(1)}s` : `${hKey} Heavy`;
    refs.cdHeavy.classList.toggle('cooling', f.cooldowns.heavy > 0);
    refs.cdSpecial.textContent =
      f.cooldowns.special > 0
        ? `${sKey} ${(f.cooldowns.special / 60).toFixed(1)}s`
        : `${sKey} Spec`;
    refs.cdSpecial.classList.toggle('cooling', f.cooldowns.special > 0);
    refs.cdDash.textContent =
      f.cooldowns.dash > 0 ? `${dKey} ${(f.cooldowns.dash / 60).toFixed(1)}s` : `${dKey} Dash`;
    refs.cdDash.classList.toggle('cooling', f.cooldowns.dash > 0);

    const showCombo = f.comboCount >= 2;
    refs.comboWrap.classList.toggle('ui-hidden', !showCombo);
    if (showCombo) {
      refs.comboCount.textContent = `${f.comboCount} HITS`;
      refs.comboMeta.textContent = `${Math.round(f.comboDamage)} DMG · ${Math.round(
        f.lastComboScaling * 100,
      )}%`;
    }
  };

  return {
    element: root,

    update(snapshot: UIStateSnapshot, settings: UserSettings): void {
      updateFighter(p1Refs, snapshot.fighters[0], snapshot);
      updateFighter(p2Refs, snapshot.fighters[1], snapshot);

      timerEl.textContent = String(Math.max(0, Math.ceil(snapshot.roundTimer)));

      if (snapshot.mode === 'arcade') {
        stageBadge.textContent = `STAGE ${snapshot.arcadeStage}/${snapshot.arcadeTotalStages}`;
      } else if (snapshot.mode === 'practice') {
        stageBadge.textContent = 'PRACTICE';
      } else if (snapshot.suddenDeath) {
        stageBadge.textContent = 'SUDDEN DEATH';
      } else {
        stageBadge.textContent = `ROUND ${snapshot.round}`;
      }

      // Beam Clash bar
      clashWrap.classList.toggle('ui-hidden', !snapshot.beamClashActive);
      if (snapshot.beamClashActive) {
        const balance = Math.max(0, Math.min(100, snapshot.clashBalance));
        clashFillP1.style.width = `${balance.toFixed(1)}%`;
        clashFillP2.style.width = `${(100 - balance).toFixed(1)}%`;
        clashSpark.style.left = `${balance.toFixed(1)}%`;
        clashPrompt.textContent = `MASH ATTACK! (${snapshot.clashRemainingSec.toFixed(1)}s)`;
      }

      // Callout popup
      const callout = snapshot.lastCallout;
      if (callout && callout.text) {
        calloutEl.textContent = callout.text;
        calloutEl.style.color = callout.colorHex ?? '#f3d37a';
        calloutEl.classList.remove('ui-hidden');
      } else {
        calloutEl.classList.add('ui-hidden');
      }

      // Ultimate Cut-In Banner
      if (snapshot.cutIn && snapshot.cutIn.active) {
        cutInSpell.textContent = snapshot.cutIn.spellName;
        cutInEl.classList.remove('ui-hidden');
      } else {
        cutInEl.classList.add('ui-hidden');
      }

      // Lightweight damage popups
      if (settings.showDamageNumbers && snapshot.recentPopups) {
        for (let i = 0; i < snapshot.recentPopups.length; i += 1) {
          const p = snapshot.recentPopups[i];
          if (!p || seenPopupIds.has(p.id)) continue;
          seenPopupIds.add(p.id);
          if (seenPopupIds.size > 160) {
            seenPopupIds.clear();
          }
          const chip = document.createElement('span');
          chip.className = 'damage-popup-chip tabular';
          if (p.heavy) chip.classList.add('heavy');
          if (p.chip) chip.classList.add('chip');
          chip.textContent = `-${Math.round(p.damage)}`;
          popupsEl.appendChild(chip);
          while (popupsEl.childElementCount > 6) {
            popupsEl.firstElementChild?.remove();
          }
          window.setTimeout(() => chip.remove(), 760);
        }
      }

      // Practice panel sync
      const isPractice = snapshot.mode === 'practice';
      practicePanel.classList.toggle('ui-hidden', !isPractice);
      if (isPractice) {
        infHp.input.checked = snapshot.training.infiniteHp;
        infMana.input.checked = snapshot.training.infiniteMana;
        infUlt.input.checked = snapshot.training.infiniteUlt;
        hitboxes.input.checked = snapshot.training.showHitboxes;

        dummyBtns.forEach((btn, id) => {
          const active = snapshot.training.dummyBehavior === id;
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
          btn.classList.toggle('ui-btn-active', active);
        });

        const p1 = snapshot.fighters[0];
        telDps.textContent = `DPS ${Math.round(p1.dps)}`;
        telCombo.textContent = `CMB ${p1.comboCount} (${Math.round(p1.comboDamage)})`;
        telFrame.textContent = p1.frameData
          ? `S/A/R ${p1.frameData.startup}/${p1.frameData.active}/${p1.frameData.recovery}`
          : 'S/A/R —';
      }
    },

    setVisible(visible: boolean): void {
      root.classList.toggle('ui-hidden', !visible);
    },

    dispose(): void {
      pauseBtn.removeEventListener('click', onPauseClick);
      seenPopupIds.clear();
      root.remove();
    },
  };
}
