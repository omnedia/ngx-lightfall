# ngx-lightfall

<a href="https://ngxui.com" target="_blank" style="display: flex;gap: .5rem;align-items: center;cursor: pointer; padding: 0 0 0 0; height: fit-content;">
  <img src="https://ngxui.com/assets/img/ngxui-logo.png" style="width: 64px;height: 64px;">
</a>

This Library is part of the NGXUI ecosystem. <br>
View all available components at https://ngxui.com

`@omnedia/ngx-lightfall` is an Angular component that renders a dynamic volumetric light‑beam effect using WebGL and
custom GLSL shaders. It supports mouse‑reactive tilt, adaptive performance scaling, animated wisps, fog, and extensive
configuration.

## Features

* Volumetric beam with fog, wisps, and flow animation
* Mouse interaction and tilt
* Automatic DPR scaling based on performance
* Full control over intensity, speed, color, and shaping
* Standalone Angular component

## Installation

```bash
npm install @omnedia/ngx-lightfall three
```

## Usage

```ts
import { NgxLightfallComponent } from '@omnedia/ngx-lightfall';

@Component({
  standalone: true,
  imports: [NgxLightfallComponent],
  template: `
    <om-lightfall
      [color]="'#c379ff'"
      [wispDensity]="1"
    ></om-lightfall>
  `,
})
export class DemoComponent {
}
```

## API

```html

<om-lightfall
  [className]="className"
  [style]="style"

  [wispDensity]="number"
  [dpr]="number"
  [mouseSmoothTime]="number"
  [mouseTiltStrength]="number"

  [horizontalBeamOffset]="number"
  [verticalBeamOffset]="number"

  [flowSpeed]="number"
  [verticalSizing]="number"
  [horizontalSizing]="number"

  [fogIntensity]="number"
  [fogScale]="number"
  [fogFallSpeed]="number"

  [wispSpeed]="number"
  [wispIntensity]="number"
  [flowStrength]="number"

  [decay]="number"
  [falloffStart]="number"

  [color]="'#rrggbb'"
></om-lightfall>
```

### Important Inputs

* **color**: Beam color
* **wispDensity**: Amount of streaks
* **wispSpeed / wispIntensity**: Wisps motion and brightness
* **fogIntensity / fogScale**: Fog density and scale
* **flowSpeed / flowStrength**: Flow animation
* **verticalSizing / horizontalSizing**: Beam shape
* **mouseTiltStrength**: Mouse‑driven tilt control
* **dpr**: Override pixel ratio (auto‑adjust enabled)

## Example

```html

<om-lightfall
  style="height:400px;width:100%;"
  [color]="'#7aa5ff'"
  [wispDensity]="1.4"
  [fogIntensity]="0.55"
  [mouseTiltStrength]="0.03"
></om-lightfall>
```

## Styling

```html

<div class="lightfall-wrap">
  <om-lightfall [color]="'#d48bff'"></om-lightfall>
</div>
```

```css
.lightfall-wrap {
    height: 350px;
    border-radius: 12px;
    overflow: hidden;
}
```

## Contributing

PRs and issues are welcome.

## License

MIT
