//go:build production

package config

import _ "embed"

const buildMode = "prod"

//go:embed prod.config.json
var embeddedConfigJSON []byte
