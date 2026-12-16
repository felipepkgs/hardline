#import <Cocoa/Cocoa.h>
#import <UserNotifications/UserNotifications.h>
#import <dispatch/dispatch.h>

@interface HardlineNotifications : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation HardlineNotifications
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))finish {
    finish(UNNotificationPresentationOptionList | UNNotificationPresentationOptionBanner);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
 didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))finish {
    NSString *path = response.notification.request.content.userInfo[@"path"];
    if ([response.actionIdentifier isEqualToString:UNNotificationDefaultActionIdentifier] && path) {
        [[NSWorkspace sharedWorkspace] activateFileViewerSelectingURLs:@[[NSURL fileURLWithPath:path]]];
    }
    finish();
}
@end

void hardline_setup_notifications(void) {
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        static HardlineNotifications *delegate;
        delegate = [[HardlineNotifications alloc] init];
        [UNUserNotificationCenter currentNotificationCenter].delegate = delegate;
    });
}

void hardline_request_notifications(void) {
    hardline_setup_notifications();
    [[UNUserNotificationCenter currentNotificationCenter] requestAuthorizationWithOptions:UNAuthorizationOptionAlert
        completionHandler:^(BOOL granted, NSError *error) {
            (void)granted;
            if (error) NSLog(@"Hardline notification authorization: %@", error.localizedDescription);
        }];
}

void hardline_notify(const char *name, const char *path) {
    @autoreleasepool {
        hardline_setup_notifications();
        UNMutableNotificationContent *content = [[UNMutableNotificationContent alloc] init];
        content.title = @"Download complete";
        content.body = [NSString stringWithUTF8String:name];
        content.userInfo = @{@"path": [NSString stringWithUTF8String:path]};
        UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:NSUUID.UUID.UUIDString
            content:content trigger:nil];
        [[UNUserNotificationCenter currentNotificationCenter] addNotificationRequest:request
            withCompletionHandler:^(NSError *error) {
                if (error) NSLog(@"Hardline notification delivery: %@", error.localizedDescription);
            }];
    }
}
