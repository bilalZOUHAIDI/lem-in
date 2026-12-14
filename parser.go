package main

import (
	"fmt"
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

func parseInput(input string) (*AntFarm, error) {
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

		// Handle special ## commands
		if line == "##start" {
			expectStart = true
			continue
		}
		if line == "##end" {
			expectEnd = true
			continue
		}

		// Comments
		if strings.HasPrefix(line, "#") {
			continue
		}

		// Number of ants (first non-comment, non-command line)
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

		// Try to parse as a room: name x y
		room, err := parseRoom(line)
		if err != nil {
			return nil, fmt.Errorf("ERROR: invalid data format, %v", err)
		}

		// Room name validation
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
	// A link contains exactly one hyphen and no spaces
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
	// Avoid duplicate links
	for _, l := range farm.Links[r1] {
		if l == r2 {
			return
		}
	}
	farm.Links[r1] = append(farm.Links[r1], r2)
	farm.Links[r2] = append(farm.Links[r2], r1)
}
