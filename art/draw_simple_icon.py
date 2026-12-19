import cairocffi as cairo
def ic(S,path):
    s=cairo.ImageSurface(cairo.FORMAT_RGB24,S,S); c=cairo.Context(s); k=S/36
    c.set_source_rgb(0x11/255,0x15/255,0x1B/255); c.paint()
    c.set_line_width(2.5*k)
    c.arc(18*k,18*k,14*k,0,6.2832); c.set_source_rgb(0xF2/255,0xA3/255,0x41/255); c.stroke()
    c.arc(18*k,18*k,8*k,0,6.2832); c.set_source_rgb(0x5A/255,0xA9/255,0xE6/255); c.stroke()
    c.arc(18*k,18*k,2.5*k,0,6.2832); c.set_source_rgb(0xF2/255,0xA3/255,0x41/255); c.fill()
    s.write_to_png(path)
for d,sz in [("mdpi",108),("hdpi",162),("xhdpi",216),("xxhdpi",324),("xxxhdpi",432)]: ic(sz,f"simple-{d}.png")
ic(432,"simple-preview.png")
