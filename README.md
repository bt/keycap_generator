# Keycap Generator <img src="public/icon.png" align="right" width="25%"/>

[![Deployment](https://github.com/srwi/keycap_generator/actions/workflows/deploy.yml/badge.svg)](https://github.com/srwi/keycap_generator/actions/workflows/deploy.yml) [![CI](https://github.com/srwi/keycap_generator/actions/workflows/ci.yml/badge.svg)](https://github.com/srwi/keycap_generator/actions/workflows/ci.yml)

[Open in browser](https://srwi.github.io/keycap_generator/)

This online keycap generator creates multi-color keycap models for 3D printing from existing or custom STL keycap base models and legend definitions.

The project separates three concepts so you can reuse shapes and layout rules to produce keycaps for custom keyboard layouts easily:

- **Models:** A base STL that defines the physical keycap geometry and profile. You can select from existing models or upload your own STL files.
- **Templates:** A reusable placement definition that describes legend position, rotation, font, scale, and color mapping for a model.
- **Keys:** A concrete instance that pairs a model with a template and specific legend text or symbol to produce an exportable mesh.

This separation makes it straightforward to assemble keyboard layouts from a small set of models and templates and export multi-color, slicer-ready 3MF files pre-configured for the **FlashForge Creator 5 Pro** (256 × 256 × 256 mm, 4 independent toolheads, selectable 0.4 mm / 0.25 mm nozzle with 0.12 mm layer height and Arachne thin-wall settings) as either a combined build-plate `.3mf` or a per-keycap `.zip` archive.

# Development

The project uses [Bun](https://bun.sh/) as the runtime and package manager, and uses Font Awesome Pro icon packages. Set your Font Awesome package token in a local `.env` file (gitignored) or shell environment before installing dependencies:

```bash
export FONTAWESOME_PACKAGE_TOKEN=your_token_here
bun install
bun dev
```
