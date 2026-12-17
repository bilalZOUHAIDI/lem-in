package antfarm

import (
	"fmt"
	"sort"
	"time"
)

type flowEdge struct {
	to   int
	rev  int
	cap  int
	flow int
	cost int
}

// Solve finds the optimal set of vertex-disjoint paths from start to end
// using min-cost max-flow (node-splitting + SPFA) and simulates all ants.
func Solve(farm *AntFarm) (*Solution, error) {
	t0 := time.Now()

	if farm == nil {
		return nil, fmt.Errorf("ERROR: invalid data format, nil farm")
	}

	// Build unique link list for Solution metadata.
	links := buildUniqueLinks(farm)

	// Index rooms 0..V-1
	n := len(farm.RoomOrder)
	roomID := make(map[string]int, n)
	idToName := make([]string, n)
	for i, name := range farm.RoomOrder {
		roomID[name] = i
		idToName[i] = name
	}

	startID, okS := roomID[farm.Start]
	endID, okE := roomID[farm.End]
	if !okS || !okE {
		return nil, fmt.Errorf("ERROR: invalid data format, missing start or end room")
	}

	// Fast path: direct link between start and end.
	for _, neigh := range farm.Links[farm.Start] {
		if neigh == farm.End {
			directPath := []string{farm.Start, farm.End}
			turn := make(Turn, farm.Ants)
			for ant := 1; ant <= farm.Ants; ant++ {
				turn[ant-1] = Move{Ant: ant, Room: farm.End}
			}
			return &Solution{
				Ants:        farm.Ants,
				Rooms:       farm.Rooms,
				Links:       links,
				Start:       farm.Start,
				End:         farm.End,
				Paths:       [][]string{directPath},
				Turns:       []Turn{turn},
				SolveTimeMs: float64(time.Since(t0).Microseconds()) / 1000.0,
			}, nil
		}
	}

	// Build node-split residual network:
	// in(v) = 2*v, out(v) = 2*v + 1
	totalNodes := 2 * n
	adj := make([][]int, totalNodes)
	edges := make([]flowEdge, 0, 4*n+4*len(links))

	addEdge := func(u, v, cap, cost int) {
		fwdIdx := len(edges)
		revIdx := fwdIdx + 1
		edges = append(edges, flowEdge{to: v, rev: revIdx, cap: cap, cost: cost})
		edges = append(edges, flowEdge{to: u, rev: fwdIdx, cap: 0, cost: -cost})
		adj[u] = append(adj[u], fwdIdx)
		adj[v] = append(adj[v], revIdx)
	}

	// Internal vertex capacity 1 for intermediate rooms
	for v := 0; v < n; v++ {
		if v == startID || v == endID {
			continue
		}
		addEdge(2*v, 2*v+1, 1, 0)
	}

	// Directed edges for each undirected link
	for _, l := range links {
		u := roomID[l[0]]
		v := roomID[l[1]]
		if u != endID && v != startID {
			addEdge(2*u+1, 2*v, 1, 1)
		}
		if v != endID && u != startID {
			addEdge(2*v+1, 2*u, 1, 1)
		}
	}

	source := 2*startID + 1
	sink := 2 * endID

	// SPFA state (reused across iterations)
	const inf = 1 << 30
	dist := make([]int, totalNodes)
	parentNode := make([]int, totalNodes)
	parentEdge := make([]int, totalNodes)
	inQueue := make([]bool, totalNodes)
	queue := make([]int, totalNodes)

	var bestPaths [][]int
	bestTurns := -1

	for {
		// Run SPFA from source to sink
		for i := range dist {
			dist[i] = inf
			inQueue[i] = false
		}
		dist[source] = 0
		head, tail := 0, 0
		queue[tail] = source
		tail++
		inQueue[source] = true

		for head != tail {
			u := queue[head]
			head++
			if head == totalNodes {
				head = 0
			}
			inQueue[u] = false

			du := dist[u]
			for _, eIdx := range adj[u] {
				e := edges[eIdx]
				if e.cap > e.flow && du+e.cost < dist[e.to] {
					dist[e.to] = du + e.cost
					parentNode[e.to] = u
					parentEdge[e.to] = eIdx
					if !inQueue[e.to] {
						queue[tail] = e.to
						tail++
						if tail == totalNodes {
							tail = 0
						}
						inQueue[e.to] = true
					}
				}
			}
		}

		if dist[sink] == inf {
			break // No more augmenting paths
		}

		// Augment 1 unit of flow
		for cur := sink; cur != source; cur = parentNode[cur] {
			eIdx := parentEdge[cur]
			revIdx := edges[eIdx].rev
			edges[eIdx].flow++
			edges[revIdx].flow--
		}

		// Extract current vertex-disjoint paths from flow
		currentPaths := extractPaths(startID, endID, adj, edges)
		sort.Slice(currentPaths, func(i, j int) bool {
			return len(currentPaths[i]) < len(currentPaths[j])
		})

		k := len(currentPaths)
		sumL := 0
		for _, p := range currentPaths {
			sumL += len(p) - 1
		}
		turns := (farm.Ants+sumL+k-1)/k - 1
		longest := len(currentPaths[k-1]) - 1

		if bestTurns == -1 || (turns < bestTurns && longest <= turns) {
			bestTurns = turns
			bestPaths = currentPaths
		} else if longest >= bestTurns {
			// Adding more/longer paths cannot reduce bestTurns
			break
		}
	}

	if len(bestPaths) == 0 {
		return nil, fmt.Errorf("ERROR: invalid data format, no path between start and end")
	}

	// Convert ID paths to room name paths
	namedPaths := make([][]string, len(bestPaths))
	for i, p := range bestPaths {
		np := make([]string, len(p))
		for j, id := range p {
			np[j] = idToName[id]
		}
		namedPaths[i] = np
	}

	turns := simulateDisjointPaths(farm.Ants, namedPaths, bestTurns)

	return &Solution{
		Ants:        farm.Ants,
		Rooms:       farm.Rooms,
		Links:       links,
		Start:       farm.Start,
		End:         farm.End,
		Paths:       namedPaths,
		Turns:       turns,
		SolveTimeMs: float64(time.Since(t0).Microseconds()) / 1000.0,
	}, nil
}

func extractPaths(startID, endID int, adj [][]int, edges []flowEdge) [][]int {
	var paths [][]int
	source := 2*startID + 1

	for _, eIdx := range adj[source] {
		e := edges[eIdx]
		if e.cap > 0 && e.flow == 1 {
			p := []int{startID}
			curr := e.to / 2
			p = append(p, curr)

			for curr != endID {
				outNode := 2*curr + 1
				next := -1
				for _, neIdx := range adj[outNode] {
					ne := edges[neIdx]
					if ne.cap > 0 && ne.flow == 1 {
						next = ne.to / 2
						break
					}
				}
				if next == -1 {
					break
				}
				p = append(p, next)
				curr = next
			}
			paths = append(paths, p)
		}
	}
	return paths
}

// simulateDisjointPaths assigns ants optimally to strictly vertex-disjoint paths
// and generates collision-free turn-by-turn moves.
func simulateDisjointPaths(antCount int, paths [][]string, totalTurns int) []Turn {
	k := len(paths)
	counts := make([]int, k)
	sumCap := 0
	for i, p := range paths {
		l := len(p) - 1
		c := totalTurns - l + 1
		if c < 0 {
			c = 0
		}
		counts[i] = c
		sumCap += c
	}

	// Trim excess capacity from longest paths first
	excess := sumCap - antCount
	for i := k - 1; i >= 0 && excess > 0; i-- {
		if counts[i] > 0 {
			take := counts[i]
			if take > excess {
				take = excess
			}
			counts[i] -= take
			excess -= take
		}
	}

	// Assign each ant 1..antCount to a path in waves (round-robin over active paths)
	// so ant IDs launch in natural order.
	type activeAnt struct {
		id      int
		pathIdx int
		pos     int // index in path; 0 = at start, len(p)-1 = at end
	}

	// Build launch schedule: per turn, which ants enter which path
	antID := 1
	rem := make([]int, k)
	copy(rem, counts)

	turns := make([]Turn, 0, totalTurns)
	var inFlight []activeAnt

	for antID <= antCount || len(inFlight) > 0 {
		moves := make(Turn, 0, len(inFlight)+k)
		nextInFlight := make([]activeAnt, 0, len(inFlight)+k)

		// Advance ants already on paths (closest to end first, though paths are disjoint)
		for _, a := range inFlight {
			a.pos++
			p := paths[a.pathIdx]
			moves = append(moves, Move{Ant: a.id, Room: p[a.pos]})
			if a.pos < len(p)-1 {
				nextInFlight = append(nextInFlight, a)
			}
		}

		// Launch one new ant per path that still has remaining ants
		for i := 0; i < k; i++ {
			if rem[i] > 0 && antID <= antCount {
				p := paths[i]
				moves = append(moves, Move{Ant: antID, Room: p[1]})
				if len(p) > 2 {
					nextInFlight = append(nextInFlight, activeAnt{
						id:      antID,
						pathIdx: i,
						pos:     1,
					})
				}
				antID++
				rem[i]--
			}
		}

		turns = append(turns, moves)
		inFlight = nextInFlight
	}

	return turns
}

func buildUniqueLinks(farm *AntFarm) [][2]string {
	seen := make(map[string]bool)
	var links [][2]string
	for _, r1 := range farm.RoomOrder {
		for _, r2 := range farm.Links[r1] {
			a, b := r1, r2
			if a > b {
				a, b = b, a
			}
			key := a + "\x00" + b
			if seen[key] {
				continue
			}
			seen[key] = true
			links = append(links, [2]string{r1, r2})
		}
	}
	return links
}
