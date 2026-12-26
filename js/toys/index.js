// The games, in the order they appear on the page. Each one is js/toys/<id>.js,
// css/toys/<id>.css and img/toys/<id>.jpg, loaded only when somebody opens it.
// Every one of them is a real idea from security that you can play.
// files: what a game needs besides its own file, so that all of them can be asked for at once. One that is
// missing here is still found, only later.
// sound: under this name a visitor's choice to mute a game is kept. A game without it makes no sound.

export const TOYS = [
  {
    id: 'phish',
    files: 'phish/messages phish/rules phish/ui phish/sheet phish/peel phish/qr phish/play phish/flight phish/cards phish/flat phish/plan phish/camera phish/house phish/gl phish/mesh phish/looks phish/rooms phish/people phish/front phish/sound',
    name: 'Phish',
    blurb: 'You are the last look before the inbox. Some of these emails are bait.',
    how: 'Lift a part to see what is under it. Then deliver the email or report it.',
    sound: 'phish.mute',
  },
  {
    id: 'brute',
    files: 'brute/attack brute/hash brute/count brute/batch brute/crew brute/work brute/tricks brute/habits brute/lists brute/walks brute/pairs brute/person brute/verdict brute/doors brute/flat brute/shapes brute/wall brute/panel brute/scene brute/view brute/gl brute/letters brute/look brute/show brute/sound brute/wheels',
    name: 'Brute Force',
    blurb: 'Make up a password. It tries to break it, for real, in your browser.',
    how: 'Make up a password and press Enter. It never leaves your browser.',
    sound: 'brute.mute',
  },
  {
    id: 'shell',
    name: 'Shell',
    blurb: 'A small computer to break into: start as guest, become root. Five\u00a0flags are hidden across this site.',
    how: 'Type help.',
  },
];
