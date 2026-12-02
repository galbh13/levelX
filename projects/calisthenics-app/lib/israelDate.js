// "Today" as YYYY-MM-DD on the PLAYER'S OWN clock (Gal, 2026-12-02).
// The phone switches timezone by itself when the player travels, so reading the
// device's local date is all it takes for "today" to follow them around the
// world — workouts, daily quests and the 4-week plan all count days by it.
// (It used to be pinned to Asia/Jerusalem for quests and UTC for workouts.)
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Old name, kept so every existing caller now gets the local date.
export const israelToday = localToday;
