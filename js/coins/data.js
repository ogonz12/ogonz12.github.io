// The eight coins, in the order they stand on the table and in the list.
// Issuers and the longer sentences live in index.html. This file is only what gets struck.
//
//   short   the big name on the front          by, below   around the ring, top and bottom
//   plus    a small raised + after the name: OSCP and OSCP+ come from one exam and share a coin
//   full    the back, one entry per line       motto       the one-line meaning under it
//   ring    machine text around the back, instead of his name
//   emblem  a drawing in art.js                engine      the engine-turned pattern under it (metal.js):
//                                                          [pattern, centre x, centre y, depth of cut]
//   shape   how the metal of the emblem is rounded: [radius of the shoulder, height]. The height may not pass 0.038.
//   metal, enamel, accent, spot   linear RGB. An enamel is coloured glass: these are what it lets through.
//   milk    1 when the accent is opaque enamel    spot    a third enamel, used inside one circle: [colour, x, y, radius]

const SILVER = [0.93, 0.905, 0.86];
const TITANIUM = [0.7, 0.685, 0.665];
const STEEL = [0.8, 0.81, 0.815];

const VERMILION = [0.96, 0.066, 0.018];
const TEAL = [0.035, 0.27, 0.29];
const PETROL = [0.02, 0.085, 0.115];
const CREAM = [0.98, 0.86, 0.66];

export const COINS = [
  {
    id: 'oscp', short: 'OSCP', plus: true, by: 'OffSec', below: 'OffSec Certified Professional', full: ['OffSec Certified', 'Professional'],
    motto: 'Break in.\nThen explain how.',
    ring: ['4F 47 7B 66 6C 69 70 5F 65 76', '65 72 79 5F 63 6F 69 6E 7D'],
    emblem: 'maze', shape: [0.0105, 0.028], engine: ['rays', 0, 0.205, 0.2], metal: SILVER, enamel: VERMILION, accent: CREAM, milk: 1,
  },
  {
    id: 'pjpt', short: 'PJPT', by: 'TCM Security', below: 'Practical Junior Penetration Tester', full: ['Practical Junior', 'Penetration Tester'],
    motto: 'From one desk\nto the whole domain.',
    emblem: 'knight', shape: [0.010, 0.034], engine: ['checks', 0, 0, 0.2], metal: SILVER, enamel: VERMILION,
  },
  {
    id: 'btl1', short: 'BTL1', by: 'Security Blue Team', below: 'Blue Team Level 1', full: ['Blue Team', 'Level 1'],
    motto: 'Find out\nwhat happened.',
    emblem: 'lighthouse', shape: [0.010, 0.032], engine: ['beams', 0, 0.398, 0.19], metal: SILVER, enamel: TEAL, accent: PETROL, spot: [CREAM, 0, 0.398, 0.07],
  },
  {
    id: 'sal1', short: 'SAL1', by: 'TryHackMe', below: 'Security Analyst Level 1', full: ['Security Analyst', 'Level 1'],
    motto: 'Know which\nalert is real.',
    emblem: 'radar', shape: [0.0070, 0.027], engine: ['sweep', 0, 0.205, 0.2], metal: SILVER, enamel: TEAL, accent: VERMILION, milk: 1,
  },
  {
    id: 'secplus', short: 'Security+', by: 'CompTIA', full: ['CompTIA', 'Security+'],
    motto: 'Know what you\nare protecting.',
    emblem: 'fort', shape: [0.0105, 0.029], engine: ['studs', 0, 0, 0.2], metal: TITANIUM, enamel: PETROL, accent: TEAL,
  },
  {
    id: 'netplus', short: 'Network+', by: 'CompTIA', full: ['CompTIA', 'Network+'],
    motto: 'Know how the\ntraffic moves.',
    emblem: 'mesh', shape: [0.0120, 0.030], engine: ['waves', 0, 0, 0.2], metal: TITANIUM, enamel: PETROL, accent: TEAL,
  },
  {
    id: 'aplus', short: 'A+', by: 'CompTIA', full: ['CompTIA', 'A+'],
    motto: 'Know the\nmachine itself.',
    emblem: 'power', shape: [0.0400, 0.036], engine: ['spun', 0, 0, 0.16], metal: STEEL,
  },
  {
    id: 'cc', short: 'CC', by: 'ISC2', below: 'Certified in Cybersecurity', full: ['Certified in', 'Cybersecurity'],
    motto: 'Know the\nfirst principles.',
    emblem: 'rings', shape: [0.0260, 0.036], engine: ['brushed', 0, 0, 0.16], metal: STEEL,
  },
];
