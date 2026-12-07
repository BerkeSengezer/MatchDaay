'use strict';

const formation = [['GK'], ['DEF', 'DEF'], ['MID', 'MID', 'MID'], ['FWD']];
const pitch = document.getElementById('pitch');
const samplePlayers = [
  { id: '1', name: 'Deniz', primary: 'DEF', secondary: 'MID' },
  { id: '2', name: 'Ece', primary: 'MID', secondary: 'DEF' },
  { id: '3', name: 'Can', primary: 'FWD', secondary: 'DEF' },
  { id: '4', name: 'Elif', primary: 'GK', secondary: 'MID' },
];
const assignments = new Map();
const dialog = document.getElementById('pick-dialog');
const select = document.getElementById('player');
let selectedSlot;

function openPicker(slotKey, position) {
  selectedSlot = slotKey;
  const occupied = assignments.has(slotKey);
  select.disabled = occupied;
  select.closest('label').hidden = occupied;
  document.getElementById('clear-slot').hidden = !occupied;
  document.getElementById('save-slot').hidden = occupied;
  const assigned = new Set(assignments.values());
  const rank = player => player.primary === position ? 0 : player.secondary === position ? 1 : 2;
  const available = samplePlayers.filter(player => !assigned.has(player.id))
    .sort((a, b) => rank(a) - rank(b));
  select.replaceChildren(new Option('Oyuncu seçin', ''));
  for (const player of available) {
    const preference = rank(player) === 0 ? ' · Birincil tercih' : rank(player) === 1 ? ' · İkincil tercih' : '';
    select.append(new Option(player.name + preference, player.id));
  }
  document.getElementById('pick-title').textContent = occupied ? 'Atamayı kaldır' : position + ' için oyuncu seç';
  dialog.showModal();
}

document.getElementById('close-picker').addEventListener('click', () => dialog.close());
document.getElementById('clear-slot').addEventListener('click', () => {
  assignments.delete(selectedSlot);
  dialog.close();
  renderPitch();
});
document.getElementById('pick-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!select.value) return;
  assignments.set(selectedSlot, select.value);
  dialog.close();
  renderPitch();
});

function renderPitch() {
  pitch.replaceChildren();
  for (const team of ['A', 'B']) {
    const section = document.createElement('section');
    section.className = 'team';
    const heading = document.createElement('h2');
    heading.textContent = 'Takım ' + team;
    section.append(heading);
    let slotIndex = 0;
    for (const positions of formation) {
      const row = document.createElement('div');
      row.className = 'line';
      for (const position of positions) {
        const slotKey = team + '-' + slotIndex++;
        const player = samplePlayers.find(candidate => candidate.id === assignments.get(slotKey));
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'slot';
        slot.textContent = player ? position + ' · ' + player.name : position;
        slot.setAttribute('aria-label', 'Takım ' + team + ' · ' + (player?.name || position));
        slot.addEventListener('click', () => openPicker(slotKey, position));
        row.append(slot);
      }
      section.append(row);
    }
    pitch.append(section);
  }
}

renderPitch();
