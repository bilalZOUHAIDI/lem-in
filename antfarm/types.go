package antfarm

// AntFarm represents the parsed ant colony graph.
type AntFarm struct {
	Ants      int
	Rooms     map[string]*Room
	Links     map[string][]string
	Start     string
	End       string
	RoomOrder []string // preserve input room order
}

// Room represents a single room in the colony.
type Room struct {
	Name string `json:"name"`
	X    int    `json:"x"`
	Y    int    `json:"y"`
}

// Move represents a single ant move: ant id -> destination room name.
type Move struct {
	Ant  int    `json:"ant"`
	Room string `json:"room"`
}

// Turn is a slice of moves happening in the same turn.
type Turn []Move

// Solution is the full result of solving a farm.
type Solution struct {
	Ants        int
	Rooms       map[string]*Room
	Links       [][2]string // unique links, each as [from, to]
	Start       string
	End         string
	Paths       [][]string // selected vertex-disjoint paths
	Turns       []Turn
	SolveTimeMs float64
}
