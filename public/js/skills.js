/* ------------------------------------------------------------------
   skills.js
   The skill buttons of both sides: their order, keys, names and pictures.
------------------------------------------------------------------- */
const icon = inside => `<svg viewBox="0 0 48 48" aria-hidden="true">${inside}</svg>`;

export const SKILLS = {
  angel: [
    { id: "shot", slot: "main", key: "Left click", name: "Basic shot", icon: icon('<path d="M40 8 27 28l-7-7z"/><path d="M22 26 8 40M17 21l-9 7M27 31l-7 9" fill="none" stroke-width="3" stroke-linecap="round"/>') },
    { id: "close", slot: "second", key: "Right click", name: "Close hit", icon: icon('<path d="M20 12C28 4 40 8 42 20c-7-3-12-1-15 4l-4 5-7-7z"/><path d="M24 24 8 40" fill="none" stroke-width="5" stroke-linecap="round"/>') },
    { id: "slash", slot: "q", key: "Q", name: "Plasmin Slash", icon: icon('<path d="M36 5C35 19 26 33 10 40 24 29 30 18 36 5z"/><path d="M27 4C25 15 18 26 6 31 16 23 22 14 27 4z"/><path d="M43 14C41 27 33 38 19 45 31 35 38 26 43 14z"/>') },
    { id: "burst", slot: "e", key: "E", name: "Nitric Burst", icon: icon('<path d="M24 3l4 11 9-7-3 11 12-1-10 7 10 8-12-1 3 11-9-7-4 11-4-11-9 7 3-11-12 1 10-8L2 17l12 1L11 7l9 7z"/>') },
    { id: "halo", slot: "r", key: "R", name: "Halo Guard", icon: icon('<circle cx="24" cy="24" r="8"/><ellipse cx="24" cy="24" rx="20" ry="8" fill="none" stroke-width="3.4" transform="rotate(-24 24 24)"/><ellipse cx="24" cy="24" rx="20" ry="8" fill="none" stroke-width="2" transform="rotate(40 24 24)"/>') }
  ],
  devil: [
    { id: "bite", slot: "main", key: "Left click", name: "Bite", icon: icon('<path d="M5 13C14 5 34 5 43 13l-4 5-4 9-4-8-5 7-3-7-4 7-5-7-4 8-3-9z"/><path d="M8 38C16 45 32 45 40 38l-3-5-4-6-4 7-5-6-4 6-5-7-4 6z"/>') },
    { id: "spike", slot: "second", key: "Right click", name: "Spike", icon: icon('<path d="M43 5 27 33 15 21z"/><path d="M19 29 6 42M13 24l-7 5M24 35l-5 7" fill="none" stroke-width="3" stroke-linecap="round"/>') },
    { id: "drill", slot: "q", key: "Q", name: "Drill", icon: icon('<path d="M10 7h28l-3 7H13z"/><path d="M14 17h20l-3 6H17z"/><path d="M18 26h12l-2.500 5h-7z"/><path d="M21.500 34h5L24 44z"/>'),
      phase2: { name: "Strand", icon: icon('<path d="M5 9C18 15 30 14 43 7M5 24c13-5 25 5 38 0M5 40c12-7 26-6 38 1M12 5c4 13 2 26-2 38M25 6c-3 12 4 24 1 37M38 5c-3 13 3 25 0 38" fill="none" stroke-width="3" stroke-linecap="round"/>') } },
    { id: "call", slot: "e", key: "E", name: "Call", icon: icon('<path d="M16 3l2 6 5-3-1 6 6 1-5 4 4 5-6-1-1 6-4-4-5 4v-6l-6-1 5-4-3-5 6 1z"/><path d="M35 20l2 5 5-2-2 5 5 2-5 3 2 5-5-1-2 5-3-4-5 3 1-6-5-2 5-3-2-5 5 1z"/><path d="M15 31l1 4 4-1-1 4 4 2-4 2 1 4-4-1-2 3-2-3-4 2 1-4-4-2 4-2-2-4 4 1z"/>') },
    { id: "pulse", slot: "r", key: "R", name: "Dark Pulse", icon: icon('<circle cx="24" cy="24" r="6.500"/><path d="M24 11a13 13 0 0 1 13 13M24 37a13 13 0 0 1-13-13M24 4a20 20 0 0 1 20 20M24 44A20 20 0 0 1 4 24" fill="none" stroke-width="3.600" stroke-linecap="round"/>') }
  ]
};
export const skillFor = (side, id) => SKILLS[side].find(s => s.id === id);

/* One round button. */
export function skillButton(s, phase = 1) {
  const b = document.createElement("div"), look = phase === 2 && s.phase2 ? s.phase2 : s;
  b.className = "skill " + s.slot; b.dataset.id = s.id;
  b.innerHTML = look.icon + `<kbd>${s.key}</kbd><em></em>`;
  return b;
}
