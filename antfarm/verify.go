package antfarm

import "fmt"

// VerifySolution checks that a Solution obeys all lem-in rules:
//   - every ant ID is in [1, farm.Ants]
//   - each ant moves at most once per turn along a valid link
//   - no two ants occupy the same intermediate room simultaneously
//   - all ants reach farm.End by the final turn
func VerifySolution(farm *AntFarm, sol *Solution) error {
	if farm == nil || sol == nil {
		return fmt.Errorf("nil farm or solution")
	}

	// Build fast link lookup
	linked := make(map[string]map[string]bool, len(farm.Rooms))
	for r, neighs := range farm.Links {
		m := make(map[string]bool, len(neighs))
		for _, n := range neighs {
			m[n] = true
		}
		linked[r] = m
	}

	pos := make([]string, farm.Ants+1)
	for i := 1; i <= farm.Ants; i++ {
		pos[i] = farm.Start
	}

	occupant := make(map[string]int, len(farm.Rooms))

	for turnIdx, turn := range sol.Turns {
		moved := make([]bool, farm.Ants+1)
		for _, m := range turn {
			if m.Ant < 1 || m.Ant > farm.Ants {
				return fmt.Errorf("turn %d: invalid ant ID %d", turnIdx+1, m.Ant)
			}
			if moved[m.Ant] {
				return fmt.Errorf("turn %d: ant %d moved more than once", turnIdx+1, m.Ant)
			}
			moved[m.Ant] = true

			cur := pos[m.Ant]
			if cur == farm.End {
				return fmt.Errorf("turn %d: ant %d moved after reaching end", turnIdx+1, m.Ant)
			}
			if !linked[cur][m.Room] {
				return fmt.Errorf("turn %d: ant %d made invalid move %s -> %s", turnIdx+1, m.Ant, cur, m.Room)
			}

			// Vacate previous intermediate room
			if cur != farm.Start && cur != farm.End {
				if occupant[cur] == m.Ant {
					delete(occupant, cur)
				}
			}

			// Check destination room occupancy (unless start/end)
			if m.Room != farm.Start && m.Room != farm.End {
				if other, busy := occupant[m.Room]; busy {
					return fmt.Errorf("turn %d: room %s occupied by both ant %d and ant %d", turnIdx+1, m.Room, other, m.Ant)
				}
				occupant[m.Room] = m.Ant
			}

			pos[m.Ant] = m.Room
		}
	}

	for ant := 1; ant <= farm.Ants; ant++ {
		if pos[ant] != farm.End {
			return fmt.Errorf("ant %d finished at %q instead of %q", ant, pos[ant], farm.End)
		}
	}
	return nil
}
