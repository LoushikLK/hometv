//go:build !production

package config

import _ "embed"

const buildMode = "dev"

//go:embed dev.config.json
var embeddedConfigJSON []byte
