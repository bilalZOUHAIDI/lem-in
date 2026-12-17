package antfarm

import (
	"fmt"
	"strconv"
	"strings"
)

// ParseInput parses lem-in formatted input into an AntFarm.
func ParseInput(input string) (*AntFarm, error) {
	farm := &AntFarm{
		Rooms: make(map[string]*Room),
		Links: make(map[string][]string),
	}

	linkSeen := make(map[string]map[string]bool)
	lines := strings.Split(input, "\n")

	var expectStart, expectEnd bool
	antsParsed := false
	parsingLinks := false

	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}

		if line == "##start" {
			if !antsParsed {
				return nil, fmt.Errorf("ERROR: invalid data format, ##start before number of ants")
			}
			if farm.Start != "" || expectStart {
				return nil, fmt.Errorf("ERROR: invalid data format, duplicate ##start")
			}
			if expectEnd {
				return nil, fmt.Errorf("ERROR: invalid data format, ##end not followed by a room")
			}
			expectStart = true
			continue
		}
		if line == "##end" {
			if !antsParsed {
				return nil, fmt.Errorf("ERROR: invalid data format, ##end before number of ants")
			}
			if farm.End != "" || expectEnd {
				return nil, fmt.Errorf("ERROR: invalid data format, duplicate ##end")
			}
			if expectStart {
				return nil, fmt.Errorf("ERROR: invalid data format, ##start not followed by a room")
			}
			expectEnd = true
			continue
		}

		// Ignore other comments/commands
		if strings.HasPrefix(line, "#") {
			continue
		}

		// First non-comment line must be the number of ants
		if !antsParsed {
			n, err := strconv.Atoi(line)
			if err != nil || n <= 0 {
				return nil, fmt.Errorf("ERROR: invalid data format, invalid number of ants")
			}
			farm.Ants = n
			antsParsed = true
			continue
		}

		// Try to parse as a link: name1-name2
		if isLink(line) {
			if expectStart || expectEnd {
				return nil, fmt.Errorf("ERROR: invalid data format, ##start/##end must be followed by a room")
			}
			parsingLinks = true
			parts := strings.SplitN(line, "-", 2)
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
			addLink(farm, linkSeen, r1, r2)
			continue
		}

		if parsingLinks {
			return nil, fmt.Errorf("ERROR: invalid data format, room defined after links: %s", line)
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
	if expectStart {
		return nil, fmt.Errorf("ERROR: invalid data format, ##start not followed by a room")
	}
	if expectEnd {
		return nil, fmt.Errorf("ERROR: invalid data format, ##end not followed by a room")
	}
	if farm.Start == "" {
		return nil, fmt.Errorf("ERROR: invalid data format, no start room found")
	}
	if farm.End == "" {
		return nil, fmt.Errorf("ERROR: invalid data format, no end room found")
	}
	if farm.Start == farm.End {
		return nil, fmt.Errorf("ERROR: invalid data format, start and end cannot be the same room")
	}

	return farm, nil
}

func isLink(line string) bool {
	if strings.ContainsAny(line, " \t") {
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

func addLink(farm *AntFarm, seen map[string]map[string]bool, r1, r2 string) {
	if seen[r1] == nil {
		seen[r1] = make(map[string]bool)
	}
	if seen[r2] == nil {
		seen[r2] = make(map[string]bool)
	}
	if seen[r1][r2] {
		return
	}
	seen[r1][r2] = true
	seen[r2][r1] = true
	farm.Links[r1] = append(farm.Links[r1], r2)
	farm.Links[r2] = append(farm.Links[r2], r1)
}
