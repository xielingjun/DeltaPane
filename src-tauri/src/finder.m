#import <AppKit/AppKit.h>

// Rust returns NULL on success or a static, localized UTF-8 error message.
extern const char *df_receive_paths(const char *request, bool chinese);

static NSArray<NSString *> *selection(NSPasteboard *board) {
    NSArray<NSURL *> *urls = [board readObjectsForClasses:@[NSURL.class]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey:@YES}];
    id legacy = [board propertyListForType:@"NSFilenamesPboardType"];
    // Some clients publish a single URL plus a full filenames list. Never
    // concatenate both representations or silently discard malformed entries.
    if ([legacy isKindOfClass:NSArray.class] && [legacy count] > urls.count) {
        for (id path in legacy) {
            if (![path isKindOfClass:NSString.class] || ![path isAbsolutePath]) return nil;
        }
        return legacy;
    }
    if (urls.count < board.pasteboardItems.count) return nil;
    NSMutableArray<NSString *> *paths = [NSMutableArray array];
    for (NSURL *url in urls) {
        if (!url.fileURL || !url.path.isAbsolutePath) return nil;
        [paths addObject:url.path];
    }
    return paths;
}

static void handle(NSPasteboard *board, NSString *action, NSString **error) {
    BOOL chinese = [NSLocale.preferredLanguages.firstObject hasPrefix:@"zh"];
    NSArray<NSString *> *paths = selection(board);
    NSData *data = paths ? [NSJSONSerialization dataWithJSONObject:@{
        @"action": action, @"paths": paths
    } options:0 error:NULL] : nil;
    NSString *json = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : nil;
    if (!json) {
        if (error) *error = chinese ? @"DeltaPane · 请选择本机文件或文件夹。"
                                    : @"DeltaPane · Select local files or folders.";
        return;
    }
    const char *failure = df_receive_paths(json.UTF8String, chinese);
    if (failure) {
        if (error) *error = [@"DeltaPane · " stringByAppendingString:
            [NSString stringWithUTF8String:failure]];
        return;
    }
    // Keep Finder available for the second selection. A comparison brings
    // the receiving window forward, even if it was previously minimized.
    if (![action isEqualToString:@"setLeft"]) {
        if (@available(macOS 14.0, *)) [NSApp activate];
        else [NSApp activateIgnoringOtherApps:YES];
    }
}

@interface DeltaPaneServices : NSObject
@end
@implementation DeltaPaneServices
- (void)compareFiles:(NSPasteboard *)board userData:(NSString *)data error:(NSString **)error {
    handle(board, @"compareFiles", error);
}
- (void)setLeft:(NSPasteboard *)board userData:(NSString *)data error:(NSString **)error {
    handle(board, @"setLeft", error);
}
- (void)compareWithLeft:(NSPasteboard *)board userData:(NSString *)data error:(NSString **)error {
    handle(board, @"compareWithLeft", error);
}
@end

static DeltaPaneServices *provider;
void df_install_service(void) {
    provider = [DeltaPaneServices new];
    [NSApp setServicesProvider:provider];
    // An upgrade in the same location can leave Finder's Services menu
    // pointing at the previous Info.plist until macOS refreshes its cache.
    NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
    NSString *key = @"DeltaPaneServicesRevision";
    if ([NSBundle.mainBundle.infoDictionary[@"NSServices"] count] >= 3 &&
        [defaults integerForKey:key] < 2) {
        dispatch_async(dispatch_get_main_queue(), ^{
            NSUpdateDynamicServices();
            [defaults setInteger:2 forKey:key];
        });
    }
}
