'use strict';

const formation = [['GK'], ['DEF', 'DEF'], ['MID', 'MID', 'MID'], ['FWD']];
const pitch = document.getElementById('pitch');

function renderPitch() {
  pitch.replaceChildren();
  for (const team of ['A', 'B']) {
    const section = document.createElement('section');
    section.className = 'team';
    const heading = document.createElement('h2');
    heading.textContent = 'Takım ' + team;
    section.append(heading);
    for (const positions of formation) {
      const row = document.createElement('div');
      row.className = 'line';
      for (const position of positions) {
        const slot = document.createElement('div');
        slot.className = 'slot';
        slot.textContent = position;
        row.append(slot);
      }
      section.append(row);
    }
    pitch.append(section);
  }
}

renderPitch();
