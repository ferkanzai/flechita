// SF Symbols as SVG, read from the system's own symbol catalogue (CoreGlyphs), so nothing of
// Apple's is bundled with flechita. Apple's licence allows SF Symbols in mock-ups of apps for its
// platforms, which is what flechita's iOS screens are.
//
//   sf-symbols <weight 1-9> <name>...   →  {"name": "<svg …>" | null, …}
//
// Weights: 1 ultralight … 4 regular … 6 semibold … 9 black. CoreUI is private API: if a macOS
// release changes it, every symbol comes back null and screenshots report the icons as unknown.
#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <dlfcn.h>
#import <objc/message.h>

static NSString *num(CGFloat v) {
  NSString *s = [NSString stringWithFormat:@"%.2f", v];
  while ([s hasSuffix:@"0"]) s = [s substringToIndex:s.length - 1];
  if ([s hasSuffix:@"."]) s = [s substringToIndex:s.length - 1];
  return [s isEqualToString:@"-0"] ? @"0" : s;
}

typedef struct { NSMutableString *d; CGFloat ox, oy; } Ctx;

static void element(void *info, const CGPathElement *e) {
  Ctx *c = info;
#define P(i) num(e->points[i].x - c->ox), num(e->points[i].y - c->oy)
  switch (e->type) {
    case kCGPathElementMoveToPoint: [c->d appendFormat:@"M%@ %@", P(0)]; break;
    case kCGPathElementAddLineToPoint: [c->d appendFormat:@"L%@ %@", P(0)]; break;
    case kCGPathElementAddQuadCurveToPoint: [c->d appendFormat:@"Q%@ %@ %@ %@", P(0), P(1)]; break;
    case kCGPathElementAddCurveToPoint: [c->d appendFormat:@"C%@ %@ %@ %@ %@ %@", P(0), P(1), P(2)]; break;
    case kCGPathElementCloseSubpath: [c->d appendString:@"Z"]; break;
  }
}

int main(int argc, char **argv) {
  @autoreleasepool {
    dlopen("/System/Library/PrivateFrameworks/CoreUI.framework/CoreUI", RTLD_NOW);
    NSURL *url = [NSURL fileURLWithPath:@"/System/Library/CoreServices/CoreGlyphs.bundle/Contents/Resources/Assets.car"];
    Class catalog = NSClassFromString(@"CUICatalog");
    id cat = catalog ? ((id (*)(id, SEL, id, NSError **))objc_msgSend)([catalog alloc], NSSelectorFromString(@"initWithURL:error:"), url, nil) : nil;
    SEL lookup = NSSelectorFromString(@"namedVectorGlyphWithName:scaleFactor:deviceIdiom:layoutDirection:glyphSize:glyphWeight:glyphPointSize:appearanceName:");
    long weight = argc > 1 ? atol(argv[1]) : 4;
    NSMutableDictionary *out = [NSMutableDictionary new];
    for (int i = 2; i < argc; i++) {
      NSString *name = [NSString stringWithUTF8String:argv[i]];
      out[name] = [NSNull null];
      if (![cat respondsToSelector:lookup]) continue;
      // Scale 1, any idiom, left to right, medium symbol scale, at 17pt (body text).
      id glyph = ((id (*)(id, SEL, id, double, long, long, long, long, double, id))objc_msgSend)(cat, lookup, name, 1.0, 0, 5, 2, weight, 17.0, nil);
      SEL pathSel = NSSelectorFromString(@"CGPath");
      if (!glyph || ![glyph respondsToSelector:pathSel]) continue;
      CGPathRef path = ((CGPathRef (*)(id, SEL))objc_msgSend)(glyph, pathSel);
      if (!path || CGPathIsEmpty(path)) continue;
      CGRect b = CGPathGetPathBoundingBox(path);
      Ctx c = {[NSMutableString new], b.origin.x, b.origin.y};
      CGPathApply(path, &c, element);
      out[name] = [NSString stringWithFormat:@"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 %@ %@\" fill=\"currentColor\"><path d=\"%@\"/></svg>",
                                             num(b.size.width), num(b.size.height), c.d];
    }
    NSData *json = [NSJSONSerialization dataWithJSONObject:out options:0 error:nil];
    fwrite(json.bytes, 1, json.length, stdout);
  }
  return 0;
}
