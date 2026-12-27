"""Writes public/fonts from the fonts of the Android app: only the weights 400 to 700, and as WOFF2, so that they are a
fraction of the size. All letters are kept. Run in web/ after one of them changes: pip install fonttools brotli
"""
from pathlib import Path
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ANDROID = Path(__file__).parents[2]
OUT = Path(__file__).parents[1] / 'public' / 'fonts'
FONTS = {
    'JetBrainsMono': ('core/designsystem/src/main/res/font/jetbrains_mono.ttf', {}),
    'Inter': ('core/designsystem/src/main/res/font/inter.ttf', {'opsz': 14}),
    'Manrope': ('feature/library/src/main/res/font/manrope_share.ttf', {}),
    'Literata': ('feature/library/src/main/res/font/literata_share.ttf', {'opsz': 12}),
}
OUT.mkdir(exist_ok=True)
for name, (path, fixed) in FONTS.items():
    font = TTFont(ANDROID / path)
    options = Options()
    options.name_IDs = ['*']
    # What needs a feature to be seen is left out: nothing here turns one on, but tabular digits.
    options.layout_features = [*options.layout_features, 'tnum']
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=font.getBestCmap())
    subsetter.subset(font)
    font = instantiateVariableFont(font, {**fixed, 'wght': (400, 400, 700)})
    font.flavor = 'woff2'
    font.save(OUT / f'{name}.woff2')
    print(name, (OUT / f'{name}.woff2').stat().st_size)
