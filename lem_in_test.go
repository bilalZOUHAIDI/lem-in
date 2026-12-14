package main

import (
	"strings"
	"testing"
)

func TestParseValidInput(t *testing.T) {
	input := `3
##start
0 1 0
1 5 0
##end
2 9 0
0-1
1-2
`

	farm, err := parseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if farm.Ants != 3 {
		t.Errorf("expected 3 ants, got %d", farm.Ants)
	}
	if farm.Start != "0" {
		t.Errorf("expected start room '0', got '%s'", farm.Start)
	}
	if farm.End != "2" {
		t.Errorf("expected end room '2', got '%s'", farm.End)
	}
	if len(farm.Rooms) != 3 {
		t.Errorf("expected 3 rooms, got %d", len(farm.Rooms))
	}
	if _, ok := farm.Links["0-1"]; !ok {
		// Check link exists in either direction
		found := false
		for _, l := range farm.Links["0"] {
			if l == "1" {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("expected link 0-1")
		}
	}
}

func TestParseMissingStart(t *testing.T) {
	input := `3
0 1 0
1 5 0
##end
2 9 0
0-1
1-2
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for missing start room")
	}
	if !strings.Contains(err.Error(), "no start room found") {
		t.Errorf("expected 'no start room found' error, got: %v", err)
	}
}

func TestParseMissingEnd(t *testing.T) {
	input := `3
##start
0 1 0
1 5 0
2 9 0
0-1
1-2
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for missing end room")
	}
	if !strings.Contains(err.Error(), "no end room found") {
		t.Errorf("expected 'no end room found' error, got: %v", err)
	}
}

func TestParseInvalidAnts(t *testing.T) {
	input := `abc
##start
0 1 0
##end
1 5 0
0-1
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for invalid number of ants")
	}
	if !strings.Contains(err.Error(), "invalid number of ants") {
		t.Errorf("expected 'invalid number of ants' error, got: %v", err)
	}
}

func TestParseDuplicateRoom(t *testing.T) {
	input := `3
##start
0 1 0
0 5 0
##end
1 9 0
0-1
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for duplicate room")
	}
	if !strings.Contains(err.Error(), "duplicate room") {
		t.Errorf("expected 'duplicate room' error, got: %v", err)
	}
}

func TestParseLinkToUnknownRoom(t *testing.T) {
	input := `3
##start
0 1 0
##end
1 5 0
0-99
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for link to unknown room")
	}
}

func TestParseSelfLink(t *testing.T) {
	input := `3
##start
0 1 0
##end
1 5 0
0-0
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for self-link")
	}
}

func TestParseRoomNameStartingWithL(t *testing.T) {
	input := `3
##start
L0 1 0
##end
1 5 0
L0-1
`

	_, err := parseInput(input)
	if err == nil {
		t.Fatal("expected error for room name starting with L")
	}
}

func TestSolveSimplePath(t *testing.T) {
	input := `3
##start
0 1 0
1 5 0
##end
2 9 0
0-1
1-2
`

	farm, err := parseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	turns, err := solve(farm)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if len(turns) == 0 {
		t.Fatal("expected at least one turn")
	}

	// Verify all moves are valid format
	for _, turn := range turns {
		for _, move := range turn {
			if !strings.HasPrefix(move, "L") {
				t.Errorf("invalid move format: %s", move)
			}
		}
	}
}

func TestSolveNoPath(t *testing.T) {
	input := `3
##start
0 1 0
##end
1 5 0
`

	farm, err := parseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	_, err = solve(farm)
	if err == nil {
		t.Fatal("expected error for no path between start and end")
	}
}

func TestSolveDirectStartEnd(t *testing.T) {
	input := `2
##start
0 1 0
##end
1 5 0
0-1
`

	farm, err := parseInput(input)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	turns, err := solve(farm)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	// With direct link 0-1 and 2 ants, both should move in first turn
	if len(turns) < 1 {
		t.Fatal("expected at least one turn")
	}
	firstTurn := turns[0]
	if len(firstTurn) != 2 {
		t.Errorf("expected 2 moves in first turn (direct path), got %d", len(firstTurn))
	}
}
