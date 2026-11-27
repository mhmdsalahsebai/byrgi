// Package deploy embeds files the control plane serves to new nodes.
package deploy

import _ "embed"

// InstallScript is the node installer template (delimiters [[ ]]).
//
//go:embed install.sh
var InstallScript string
