# Space Combat Draft

Hot-seat prototype for a space 4X combat system based on the Dice Draft dice-combat idea.

## Current Combat Model

- Each player has a symmetric balanced 10-card deck.
- Before battle, each player randomly draws 6 cards from their own deck.
- Each player chooses which 3 ships from hand start the battle.
- After round 1 and round 2, each player chooses one more ship from hand as a reinforcement.
- Dice are not taken from one shared table pool.
- Each player has their own common dice pool.
- When a ship enters battle, it immediately rolls its printed dice into its owner's pool.
- Players move dice from their reserve onto the active ship. Abilities spend from that ship's charge.

## Run Locally

```bash
npm install
npm run dev
```

Useful checks:

```bash
npm run build
npm run lint
```

## Balance lab

```bash
npm run simulate -- --seeds 200 --rounds 6
npm run simulate -- --profile screen --seeds 30 --json
```

The simulator uses the same combat engine and Full deck as the browser. Three rule-based bots
play fast attack, siege, and escort-and-repair doctrines. Mixed matchups swap player slots for
each seed. The bots evaluate one activation ahead, using the real resolution and dice payment.

The available profiles are `baseline`, `screen` (a reserve die buys a lethal-hit intercept),
`probe` (Blade's conditional strike deals 2 damage), and `combined`. Experimental rules apply
only to the simulation. `--prefix` selects a different deterministic seed series. At the round cap,
surviving Glory decides the simulated result. The output reports how often that cap was needed
and how often a ship was lost in round one before taking its first turn.

### Faction pool

```bash
npm run simulate -- --list-cards
npm run simulate -- --catalog factions --seeds 30 --json
npm run simulate -- --catalog factions --profile tempo --match aegis/rush:forge/siege --seeds 30
```

[The 27-card pool](app/fleet-lab/faction-cards.mjs) has nine ships each for `veil` (raids and disruption),
`aegis` (escort and repair), and `forge` (charge and heavy fire). Every faction can field
`rush`, `screen`, or `siege`. An automatic ten-card deck uses seven home ships and three allies.
For a selected matchup, override either deck with `--deck-a` or `--deck-b` and ten comma-separated
card IDs. Custom decks require at least seven ships from their declared faction. Each player draws
six, deploys three, and can bring one reinforcement into each later round.

Faction experiments default to three rounds. They compare `baseline`, `screen`, `tempo`, `objective`, and `recovery`.
The `tempo` profile keeps interception and adds one die of value 2 per color to each reserve
before rounds two and three. The `objective` profile keeps that rhythm and awards one control
point per round to the side that dealt more hull damage. Surviving Glory breaks a control tie.
The `recovery` profile also counts each restored HP as half a point of pressure when deciding
who earned the round's control point.
The other profiles decide the result by surviving Glory after round three. JSON output
includes the full matchup matrix, lead changes, and per-card deck, hand, deployment, survival,
and ability-use counts. In `screen` and `tempo`, ships flagged as interceptors can spend a blue
reserve die once per round to redirect a lethal single-target hit if they can survive it.

The playable lab is at `/fleet-lab`, with a direct gallery at `/fleet-lab?view=gallery`. Each side may
add one ship from hand before each of rounds two and three. The browser opponent uses a bounded
search of the next three activations. Benchmark the playable rules and opponent with
`npm run simulate:lab -- --seeds 40`.
