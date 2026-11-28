export function createHealthController(getHealth) {
  return (req, res) => res.json(getHealth());
}
