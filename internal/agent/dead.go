package agent

import (
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"

	"byrgi/internal/agent/drivers"
)

func containerListDead() container.ListOptions {
	return container.ListOptions{All: true, Filters: filters.NewArgs(
		filters.Arg("label", drivers.LabelManaged+"=true"),
		filters.Arg("label", drivers.LabelDeployment),
		filters.Arg("status", "exited"),
		filters.Arg("status", "dead"),
	)}
}

func containerListDeployments() container.ListOptions {
	return container.ListOptions{All: true, Filters: filters.NewArgs(
		filters.Arg("label", drivers.LabelManaged+"=true"),
		filters.Arg("label", drivers.LabelDeployment),
	)}
}
