package main

import (
	"embed"
	"io/fs"
	"log"
	"runtime"

	"hometv/backend"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func init() {
	// Register custom events for Wails v3 binding generation and typed event delivery.
	application.RegisterEvent[backend.AppExitEvent]("hometv:app-exited")
	application.RegisterEvent[backend.FileOpProgress]("hometv:fileop-progress")
}

func main() {
	backend.LoadDotEnv()
	frontendFS, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		log.Fatalf("Failed to mount embedded frontend assets: %v", err)
	}

	homeTVService := NewApp()

	app := application.New(application.Options{
		Name:        "HomeTV",
		Description: "Liquid Glass Smart TV Launcher for Linux",
		Services: []application.Service{
			application.NewService(homeTVService),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(frontendFS),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	winOpts := application.WebviewWindowOptions{
		Title:            "HomeTV",
		Width:            1920,
		Height:           1080,
		MinWidth:         1280,
		MinHeight:        720,
		StartState:       application.WindowStateFullscreen,
		Frameless:        true,
		BackgroundColour: application.NewRGB(8, 10, 16),
		URL:              "/",
		Linux: application.LinuxWindow{
			WebviewGpuPolicy: application.WebviewGpuPolicyOnDemand,
		},
	}
	if runtime.GOOS != "linux" {
		// Use a resizable normal window on macOS/Windows dev machines so smaller logical screens aren't cropped.
		winOpts.Width = 1280
		winOpts.Height = 800
		winOpts.MinWidth = 960
		winOpts.MinHeight = 600
		winOpts.StartState = application.WindowStateNormal
		winOpts.Frameless = false
	}

	mainWindow := app.Window.NewWithOptions(winOpts)

	homeTVService.AttachRuntime(app, mainWindow)

	if err := app.Run(); err != nil {
		log.Fatalf("HomeTV failed to start: %v", err)
	}
}
