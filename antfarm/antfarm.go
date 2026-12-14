package antfarm

import (
	"container/list"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// AntFarm represents the parsed colony.
type AntFarm struct {
	Ants    int
	Rooms   map[string]*Room
	Links   map[string][]string
	Start   string
	End     string
	RoomOrder []string // preserve order for output
}

// Room represents a single room in the colony.
type Room struct {
	Name string
	X    int
	Y    int
}

// Move represents a single ant move: ant id -> room name.
type Move struct {
	Ant  int
	Room string
}

// Turn is a slice of moves happening in the same turn.
type Turn []Move

// Solution is the full result of solving a farm.
type Solution struct {
	Ants   int
	Rooms  map[string]*Room
	Links  [][2]string // unique links, each as [from, to]
	Start  string
	End    string
	Turns  []Turn
}

// ParseInput parses lem-in formatted input into an AntFarm.
func ParseInput(input string) (*AntFarm, error) {
	farm := &AntFarm{
		Rooms:  make(map[string]*Room),
		Links:  make(map[string][]string),
	}

	lines := strings.Split(input, "\n")
	var expectStart, expectEnd bool
	antsParsed := false

	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}

		if line == "##start" {
			expectStart = true
			continue
		}
		if line == "##end" {
			expectEnd = true
			continue
		}

		if strings.HasPrefix(line, "#") {
			continue
		}

		if !antsParsed {
			n, err := strconv.Atoi(line)
			if err != nil || n <= 0 {
				return nil, fmt.Errorf("ERROR: invalid data format, invalid number of ants")
			}
			farm.Ants = n
			antsParsed = true
			continue
		}

		if isLink(line) {
			parts := strings.SplitN(line, "-", 2)
			if len(parts) != 2 {
				return nil, fmt.Errorf("ERROR: invalid data format, malformed link: %s", line)
			}
			r1, r2 := parts[0], parts[1]
			if _, ok := farm.Rooms[r1]; !ok {
				return nil, fmt.Errorf("ERROR: invalid data format, link to unknown room: %s", r1)
			}
			if _, ok := farm.Rooms[r2]; !ok {
				return nil, fmt.Errorf("ERROR: invalid data format, link to unknown room: %s", r2)
			}
			if r1 == r2 {
				return nil, fmt.Errorf("ERROR: invalid data format, room links to itself: %s", r1)
			}
			addLink(farm, r1, r2)
			continue
		}

		room, err := parseRoom(line)
		if err != nil {
			return nil, fmt.Errorf("ERROR: invalid data format, %v", err)
		}

		if strings.HasPrefix(room.Name, "L") || strings.HasPrefix(room.Name, "#") {
			return nil, fmt.Errorf("ERROR: invalid data format, invalid room name: %s", room.Name)
		}
		if strings.Contains(room.Name, " ") {
			return nil, fmt.Errorf("ERROR: invalid data format, room name contains spaces: %s", room.Name)
		}
		if _, exists := farm.Rooms[room.Name]; exists {
			return nil, fmt.Errorf("ERROR: invalid data format, duplicate room: %s", room.Name)
		}

		farm.Rooms[room.Name] = room
		farm.RoomOrder = append(farm.RoomOrder, room.Name)

		if expectStart {
			farm.Start = room.Name
			expectStart = false
		}
		if expectEnd {
			farm.End = room.Name
			expectEnd = false
		}
	}

	if !antsParsed {
		return nil, fmt.Errorf("ERROR: invalid data format, no number of ants found")
	}
	if farm.Start == "" {
		return nil, fmt.Errorf("ERROR: invalid data format, no start room found")
	}
	if farm.End == "" {
		return nil, fmt.Errorf("ERROR: invalid data format, no end room found")
	}

	return farm, nil
}

func isLink(line string) bool {
	if strings.Contains(line, " ") {
		return false
	}
	parts := strings.Split(line, "-")
	return len(parts) == 2 && parts[0] != "" && parts[1] != ""
}

func parseRoom(line string) (*Room, error) {
	parts := strings.Fields(line)
	if len(parts) != 3 {
		return nil, fmt.Errorf("invalid room line: %s", line)
	}
	x, err := strconv.Atoi(parts[1])
	if err != nil {
		return nil, fmt.Errorf("invalid x coordinate: %s", parts[1])
	}
	y, err := strconv.Atoi(parts[2])
	if err != nil {
		return nil, fmt.Errorf("invalid y coordinate: %s", parts[2])
	}
	return &Room{Name: parts[0], X: x, Y: y}, nil
}

func addLink(farm *AntFarm, r1, r2 string) {
	for _, l := range farm.Links[r1] {
		if l == r2 {
			return
		}
	}
	farm.Links[r1] = append(farm.Links[r1], r2)
	farm.Links[r2] = append(farm.Links[r2], r1)
}

// path is a sequence of room names from start to end.
type path []string

// Solve finds paths from start to end and simulates moving all ants.
func Solve(farm *AntFarm) (*Solution, error) {
	paths := findShortestPaths(farm)
	if len(paths) == 0 {
		return nil, fmt.Errorf("ERROR: invalid data format, no path between start and end")
	}

	sort.Slice(paths, func(i, j int) bool {
		return len(paths[i]) < len(paths[j])
	})

	turns := simulateAnts(farm, paths)

	// Build unique link list (each link once, canonical order).
	seen := make(map[string]bool)
	var links [][2]string
	for r1, neighs := range farm.Links {
		for _, r2 := range neighs {
			key := r1 + "-" + r2
			keyRev := r2 + "-" + r1
			if seen[key] || seen[keyRev] {
				continue
			}
			seen[key] = true
			links = append(links, [2]string{r1, r2})
		}
	}

	return &Solution{
		Ants:  farm.Ants,
		Rooms: farm.Rooms,
		Links: links,
		Start: farm.Start,
		End:   farm.End,
		Turns: turns,
	}, nil
}

func findShortestPaths(farm *AntFarm) []path {
	dist := bfsDistances(farm, farm.Start)
	if _, ok := dist[farm.End]; !ok {
		return nil
	}

	var paths []path
	var current path
	visited := make(map[string]bool)

	var dfs func(node string)
	dfs = func(node string) {
		current = append(current, node)
		visited[node] = true

		if node == farm.End {
			p := make(path, len(current))
			copy(p, current)
			paths = append(paths, p)
		} else {
			for _, neighbor := range farm.Links[node] {
				if !visited[neighbor] && dist[neighbor] == dist[node]+1 {
					dfs(neighbor)
				}
			}
		}

		visited[node] = false
		current = current[:len(current)-1]
	}

	dfs(farm.Start)
	return paths
}

func bfsDistances(farm *AntFarm, start string) map[string]int {
	dist := make(map[string]int)
	dist[start] = 0
	q := list.New()
	q.PushBack(start)

	for q.Len() > 0 {
		node := q.Remove(q.Front()).(string)
		for _, neighbor := range farm.Links[node] {
			if _, ok := dist[neighbor]; !ok {
				dist[neighbor] = dist[node] + 1
				q.PushBack(neighbor)
			}
		}
	}
	return dist
}

func simulateAnts(farm *AntFarm, paths []path) []Turn {
	antCount := farm.Ants
	end := farm.End

	antPath := make([]int, antCount+1)
	for i := 1; i <= antCount; i++ {
		antPath[i] = (i - 1) % len(paths)
	}

	antPos := make([]int, antCount+1)
	for i := 1; i <= antCount; i++ {
		antPos[i] = 0
	}

	finished := make([]bool, antCount+1)
	finishedCount := 0

	roomOccupant := make(map[string]int)

	var turns []Turn

	for finishedCount < antCount {
		var moves Turn

		for ant := antCount; ant >= 1; ant-- {
			if finished[ant] {
				continue
			}

			p := paths[antPath[ant]]

			if antPos[ant] == 0 {
				if len(p) < 2 {
					continue
				}
				firstRoom := p[1]

				if firstRoom == end {
					moves = append(moves, Move{Ant: ant, Room: end})
					finished[ant] = true
					finishedCount++
					antPos[ant] = -1
				} else if roomOccupant[firstRoom] == 0 {
					roomOccupant[firstRoom] = ant
					antPos[ant] = 1
					moves = append(moves, Move{Ant: ant, Room: firstRoom})
				}
			} else if antPos[ant] > 0 {
				curIdx := antPos[ant]
				if curIdx >= len(p)-1 {
					continue
				}
				nextRoom := p[curIdx+1]
				curRoom := p[curIdx]

				if nextRoom == end {
					roomOccupant[curRoom] = 0
					moves = append(moves, Move{Ant: ant, Room: end})
					finished[ant] = true
					finishedCount++
					antPos[ant] = -1
				} else if roomOccupant[nextRoom] == 0 {
					roomOccupant[curRoom] = 0
					roomOccupant[nextRoom] = ant
					antPos[ant] = curIdx + 1
					moves = append(moves, Move{Ant: ant, Room: nextRoom})
				}
			}
		}

		if len(moves) > 0 {
			turns = append(turns, moves)
		}

		if len(turns) > 10000 {
			break
		}
	}

	return turns
}
