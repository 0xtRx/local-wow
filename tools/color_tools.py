"""Color tools. They run entirely in the browser (static/apps/*.js),
so they have no server handler; the registry just lists them."""
from .registry import Tool, register

C = "color"


def app_tool(slug, name, group, icon, desc, long=""):
    register(Tool(slug, name, C, desc, [], handler=None, group=group, icon=icon, page="app",
                  needs_files=False, multiple=False, long_description=long))


app_tool("palette-generator", "Palette Generator", "Palettes", "palette",
         "Create beautiful color palettes in seconds",
         "Press space to generate. Lock the colors you like, tweak, reorder and export.")
app_tool("image-palette", "Palette from Image", "Palettes", "image",
         "Extract the main colors of a photo",
         "Drop an image and get its dominant colors as a palette.")
app_tool("shade-generator", "Shade Generator", "Palettes", "layers",
         "Turn one color into a full 50–950 shade scale",
         "Generate a balanced scale of tints and shades for design systems, CSS and Tailwind.")
app_tool("color-picker", "Color Picker & Converter", "Colors", "droplet",
         "Pick a color and convert HEX, RGB, HSL, CMYK",
         "Pick from the screen or an image, and convert between all common color formats.")
app_tool("contrast-checker", "Contrast Checker", "Colors", "contrast",
         "Check text and background colors against WCAG",
         "See the contrast ratio, WCAG AA/AAA results and get a fix suggestion.")
app_tool("gradient-maker", "Gradient Maker", "Colors", "gradient",
         "Design CSS gradients and export them",
         "Build linear, radial or conic gradients with any number of color stops.")
