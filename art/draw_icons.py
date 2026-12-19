import cairocffi as cairo, math, sys
def board(cx, cy, R, ctx):
    order=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]
    rings=[(1.0,0.90,'ring'),(0.90,0.62,'single'),(0.62,0.53,'ring'),(0.53,0.16,'single')]
    # outer black rim
    ctx.arc(cx,cy,R*1.10,0,2*math.pi); ctx.set_source_rgb(0.07,0.08,0.10); ctx.fill()
    for i in range(20):
        a0=math.radians(-90-9+i*18); a1=a0+math.radians(18)
        for ro,ri,kind in rings:
            ctx.new_path(); ctx.arc(cx,cy,R*ro,a0,a1); ctx.arc_negative(cx,cy,R*ri,a1,a0); ctx.close_path()
            if kind=='ring': c=(0.85,0.20,0.22) if i%2==0 else (0.16,0.62,0.36)
            else: c=(0.10,0.11,0.13) if i%2==0 else (0.93,0.89,0.80)
            ctx.set_source_rgb(*c); ctx.fill()
    ctx.arc(cx,cy,R*0.16,0,2*math.pi); ctx.set_source_rgb(0.16,0.62,0.36); ctx.fill()
    ctx.arc(cx,cy,R*0.07,0,2*math.pi); ctx.set_source_rgb(0.85,0.20,0.22); ctx.fill()
    # glowing LED ring
    for w,al in [(R*0.16,0.10),(R*0.09,0.22),(R*0.035,0.95)]:
        ctx.arc(cx,cy,R*1.20,0,2*math.pi); ctx.set_line_width(w); ctx.set_source_rgba(0.95,0.64,0.25,al); ctx.stroke()
def dart(ctx,x,y,ang,L):
    ctx.save(); ctx.translate(x,y); ctx.rotate(ang)
    ctx.set_source_rgb(0.8,0.82,0.85); ctx.move_to(0,0); ctx.line_to(L*0.18,-L*0.012); ctx.line_to(L*0.18,L*0.012); ctx.close_path(); ctx.fill()
    ctx.set_source_rgb(0.35,0.66,0.90); ctx.rectangle(L*0.18,-L*0.03,L*0.36,L*0.06); ctx.fill()
    ctx.set_source_rgb(0.75,0.77,0.80); ctx.rectangle(L*0.54,-L*0.012,L*0.22,L*0.024); ctx.fill()
    ctx.set_source_rgb(0.95,0.64,0.25); ctx.move_to(L*0.72,0); ctx.line_to(L,-L*0.11); ctx.line_to(L*0.98,0); ctx.line_to(L,L*0.11); ctx.close_path(); ctx.fill()
    ctx.restore()
def bg(ctx,W,H):
    g=cairo.LinearGradient(0,0,W,H); g.add_color_stop_rgb(0,0.09,0.11,0.15); g.add_color_stop_rgb(1,0.05,0.06,0.08)
    ctx.set_source(g); ctx.paint()
    r=cairo.RadialGradient(W*0.25,H*0.5,0,W*0.25,H*0.5,H*0.9); r.add_color_stop_rgba(0,0.95,0.64,0.25,0.18); r.add_color_stop_rgba(1,0.95,0.64,0.25,0)
    ctx.set_source(r); ctx.paint()
def banner(W,H,path):
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,H); ctx=cairo.Context(s); bg(ctx,W,H)
    u=H/180
    board(W*0.235,H*0.5,H*0.30,ctx)
    dart(ctx,W*0.235+6*u,H*0.5-5*u,math.radians(-38),72*u)
    ctx.select_font_face("Montserrat",cairo.FONT_SLANT_NORMAL,cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(52*u); ctx.set_source_rgb(0.95,0.96,0.97); ctx.move_to(W*0.47,H*0.53); ctx.show_text("Darts")
    ctx.set_source_rgb(0.95,0.64,0.25); ctx.move_to(W*0.47,H*0.80); ctx.show_text("TV")
    s.write_to_png(path)
def icon(S,path):
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,S,S); ctx=cairo.Context(s)
    ctx.arc(S/2,S/2,S/2,0,2*math.pi); ctx.clip(); bg(ctx,S,S)
    board(S/2,S/2,S*0.34,ctx); dart(ctx,S/2+S*0.02,S/2-S*0.02,math.radians(-38),S*0.4)
    s.write_to_png(path)
banner(1280,720,"preview.png")
for d,f in [("xhdpi",1),("xxhdpi",2)]: banner(320*f,180*f,f"banner-{d}.png")
for d,sz in [("mdpi",48),("hdpi",72),("xhdpi",96),("xxhdpi",144),("xxxhdpi",192)]: icon(sz,f"icon-{d}.png")
icon(512,"icon-preview.png")

def tile(S,path):
    s=cairo.ImageSurface(cairo.FORMAT_RGB24,S,S); ctx=cairo.Context(s)
    g=cairo.LinearGradient(0,0,S,S); g.add_color_stop_rgb(0,0.10,0.12,0.16); g.add_color_stop_rgb(1,0.05,0.06,0.08); ctx.set_source(g); ctx.paint()
    r=cairo.RadialGradient(S*0.5,S*0.38,0,S*0.5,S*0.38,S*0.6); r.add_color_stop_rgba(0,0.95,0.64,0.25,0.20); r.add_color_stop_rgba(1,0.95,0.64,0.25,0); ctx.set_source(r); ctx.paint()
    board(S*0.5,S*0.38,S*0.225,ctx); dart(ctx,S*0.5+S*0.01,S*0.38-S*0.01,math.radians(-38),S*0.27)
    ctx.select_font_face("Montserrat",cairo.FONT_SLANT_NORMAL,cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(S*0.19)
    t1,t2="Darts ","TV"
    w1=ctx.text_extents(t1)[4]; w2=ctx.text_extents(t2)[4]; x=(S-(w1+w2))/2; y=S*0.90
    ctx.move_to(x,y); ctx.set_source_rgb(0.95,0.96,0.97); ctx.show_text(t1)
    ctx.set_source_rgb(0.95,0.64,0.25); ctx.show_text(t2)
    s.write_to_png(path)
tile(640,"tile-preview.png")
for d,sz in [("mdpi",160),("hdpi",240),("xhdpi",320),("xxhdpi",480),("xxxhdpi",640)]: tile(sz,f"tile-{d}.png")
