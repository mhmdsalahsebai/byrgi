package gateway

import (
	"reflect"
	"testing"
)

func TestKeyScopeFilter(t *testing.T) {
	ms := []registeredModel{{"demo/llm", "prod"}, {"demo/staging/llm", "stg"}, {"demo/embed", "prod"}}
	cases := []struct {
		name  string
		scope KeyScope
		want  []string
	}{
		{"all", KeyScope{}, []string{"demo/embed", "demo/llm", "demo/staging/llm"}},
		{"env", KeyScope{EnvID: "prod"}, []string{"demo/embed", "demo/llm"}},
		{"models", KeyScope{Models: []string{"demo/llm", "demo/staging/llm"}}, []string{"demo/llm", "demo/staging/llm"}},
		{"env and models", KeyScope{EnvID: "stg", Models: []string{"demo/llm"}}, []string{}},
		{"model not running", KeyScope{Models: []string{"demo/other"}}, []string{}},
	}
	for _, c := range cases {
		if got := c.scope.filter(ms); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}
