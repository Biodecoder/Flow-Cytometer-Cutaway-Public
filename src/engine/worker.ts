import { Cytometer, HZ, type Command } from './index';
const lab = new Cytometer();
let credit = 0,
  last = performance.now();
const publish = () => self.postMessage(lab.takeUpdate());
const advancing = () => ['running','draining','priming'].includes(lab.state.status);
function advance() {
  const now = performance.now();
  if (advancing()) {
    credit += ((now - last) * HZ * lab.state.speed) / 1000;
    const ticks = Math.floor(credit);
    credit -= ticks;
    lab.advanceTicks(ticks);
  }
  last = now;
}
self.onmessage = (event: MessageEvent<Command>) => {
  advance();
  lab.command(event.data);
  if (['fresh', 'prepared', 'step', 'strobe-step', 'repeat', 'follow-birth'].includes(event.data.type)) credit = 0;
  publish();
};
setInterval(() => {
  if (advancing()) {
    advance();
    publish();
  } else last = performance.now();
}, 50);
publish();
