// The standard tournament. Blinds grow by a third to a half every ten hands,
// so an eight-player game lasts about 125 hands instead of 60 with doubling.
export const tourney = {
  stack: 3000,
  smallBlind: 10,
  raiseEvery: 10,
  manualBlinds: [15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000],
};
