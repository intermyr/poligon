export const TEAMS = ['a', 'b'];
/** What a player wears, by his slot in the room: 1, 3, 5, 7 are team A, the others team B. Looks only: there are no team rules. */
export const teamOf = (id) => TEAMS[(id - 1) & 1];
