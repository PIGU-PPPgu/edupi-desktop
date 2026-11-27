const fs = require('fs');
const path = require('path');
const {
  withDangerousMod,
  withEntitlementsPlist,
  withXcodeProject,
} = require('@expo/config-plugins');

const APP_GROUP_ID = 'group.com.abcwyc.edupi';
const DEPLOYMENT_TARGET = '16.4';

function buildEntitlementsPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.application-groups</key>
  <array>
    <string>${APP_GROUP_ID}</string>
  </array>
</dict>
</plist>
`;
}

function buildWidgetInfoPlist(shortVersion, buildVersion) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>EduPi 小组件</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>${shortVersion}</string>
  <key>CFBundleVersion</key>
  <string>${buildVersion}</string>
  <key>NSSupportsLiveActivities</key>
  <true/>
  <key>NSSupportsLiveActivitiesFrequentUpdates</key>
  <true/>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
`;
}

function buildShareInfoPlist(shortVersion, buildVersion) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>发给 EduPi</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>${shortVersion}</string>
  <key>CFBundleVersion</key>
  <string>${buildVersion}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionAttributes</key>
    <dict>
      <key>NSExtensionActivationRule</key>
      <dict>
        <key>NSExtensionActivationSupportsText</key>
        <true/>
        <key>NSExtensionActivationSupportsWebURLWithMaxCount</key>
        <integer>1</integer>
        <key>NSExtensionActivationSupportsImageWithMaxCount</key>
        <integer>3</integer>
        <key>NSExtensionActivationSupportsFileWithMaxCount</key>
        <integer>1</integer>
      </dict>
    </dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.share-services</string>
    <key>NSExtensionPrincipalClass</key>
    <string>$(PRODUCT_MODULE_NAME).ShareViewController</string>
  </dict>
</dict>
</plist>
`;
}

function addExtensionTarget(project, opts) {
  const {
    name,
    bundleId,
    swiftFileNames,
    teamId,
    shortVersion,
    buildVersion,
    frameworks,
  } = opts;

  const existingTarget = project.pbxTargetByName(name);
  if (existingTarget) {
    return;
  }

  const target = project.addTarget(name, 'app_extension', name, bundleId);
  const groupKey = project.pbxCreateGroup(name, name);
  const mainGroupId = project.getFirstProject().firstProject.mainGroup;
  project.addToPbxGroup(groupKey, mainGroupId);

  const swiftRelPaths = swiftFileNames.map((fn) => `${name}/${fn}`);
  const infoRelPath = `${name}/Info.plist`;
  const entRelPath = `${name}/${name}.entitlements`;

  project.addFile(infoRelPath, groupKey);
  project.addFile(entRelPath, groupKey);

  // Explicitly create Sources & Frameworks build phases for the extension target
  project.addBuildPhase(
    swiftRelPaths,
    'PBXSourcesBuildPhase',
    'Sources',
    target.uuid,
  );
  project.addBuildPhase(
    frameworks,
    'PBXFrameworksBuildPhase',
    'Frameworks',
    target.uuid,
  );

  // Configure build settings on all configurations of the extension target
  const configs = project.pbxXCBuildConfigurationSection();
  const targetConfigListUuid = target.pbxNativeTarget.buildConfigurationList;
  const configLists = project.pbxXCConfigurationList();
  const targetConfigList = configLists[targetConfigListUuid];
  const configRefs = (targetConfigList && targetConfigList.buildConfigurations) || [];

  for (const ref of configRefs) {
    const cfg = configs[ref.value];
    if (!cfg || !cfg.buildSettings) continue;
    const bs = cfg.buildSettings;
    bs.APPLICATION_EXTENSION_API_ONLY = 'YES';
    bs.CLANG_ENABLE_MODULES = 'YES';
    bs.CODE_SIGN_ENTITLEMENTS = `"${entRelPath}"`;
    bs.CODE_SIGN_STYLE = 'Automatic';
    bs.CURRENT_PROJECT_VERSION = `"${buildVersion}"`;
    bs.DEVELOPMENT_TEAM = teamId;
    bs.GENERATE_INFOPLIST_FILE = 'NO';
    bs.INFOPLIST_FILE = `"${infoRelPath}"`;
    bs.IPHONEOS_DEPLOYMENT_TARGET = DEPLOYMENT_TARGET;
    bs.LD_RUNPATH_SEARCH_PATHS = '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"';
    bs.MARKETING_VERSION = `"${shortVersion}"`;
    bs.PRODUCT_BUNDLE_IDENTIFIER = `"${bundleId}"`;
    bs.PRODUCT_NAME = `"$(TARGET_NAME)"`;
    bs.SKIP_INSTALL = 'YES';
    bs.SWIFT_EMIT_LOC_STRINGS = 'YES';
    bs.SWIFT_VERSION = '5.9';
    bs.TARGETED_DEVICE_FAMILY = '"1,2"';
  }
}

function withEduPiExtensions(config) {
  const mainBundleId = config.ios?.bundleIdentifier || 'com.abcwyc.edupi';
  const teamId = config.ios?.appleTeamId || 'BY3XZG2839';
  const shortVersion = config.version || '1.0.0';
  const buildVersion = String(config.ios?.buildNumber || '22');

  // 1. Ensure App Group & Time-Sensitive Notification entitlements on main app
  config = withEntitlementsPlist(config, (mod) => {
    const existing = Array.isArray(mod.modResults['com.apple.security.application-groups'])
      ? mod.modResults['com.apple.security.application-groups']
      : [];
    if (!existing.includes(APP_GROUP_ID)) {
      existing.push(APP_GROUP_ID);
    }
    mod.modResults['com.apple.security.application-groups'] = existing;
    mod.modResults['com.apple.developer.usernotifications.time-sensitive'] = true;
    return mod;
  });

  // 2. Copy Swift sources & generate Info.plist / entitlements into ios/EduPiWidget & ios/EduPiShare
  config = withDangerousMod(config, [
    'ios',
    async (mod) => {
      const iosRoot = mod.modRequest.platformProjectRoot;
      const srcRoot = path.join(mod.modRequest.projectRoot, 'plugins', 'ios-extensions');

      const widgetDir = path.join(iosRoot, 'EduPiWidget');
      fs.mkdirSync(widgetDir, { recursive: true });
      fs.copyFileSync(
        path.join(srcRoot, 'Shared', 'EduPiActivityAttributes.swift'),
        path.join(widgetDir, 'EduPiActivityAttributes.swift'),
      );
      fs.copyFileSync(
        path.join(srcRoot, 'EduPiWidget', 'EduPiWidget.swift'),
        path.join(widgetDir, 'EduPiWidget.swift'),
      );
      fs.writeFileSync(
        path.join(widgetDir, 'Info.plist'),
        buildWidgetInfoPlist(shortVersion, buildVersion),
      );
      fs.writeFileSync(
        path.join(widgetDir, 'EduPiWidget.entitlements'),
        buildEntitlementsPlist(),
      );

      const shareDir = path.join(iosRoot, 'EduPiShare');
      fs.mkdirSync(shareDir, { recursive: true });
      fs.copyFileSync(
        path.join(srcRoot, 'EduPiShare', 'ShareViewController.swift'),
        path.join(shareDir, 'ShareViewController.swift'),
      );
      fs.writeFileSync(
        path.join(shareDir, 'Info.plist'),
        buildShareInfoPlist(shortVersion, buildVersion),
      );
      fs.writeFileSync(
        path.join(shareDir, 'EduPiShare.entitlements'),
        buildEntitlementsPlist(),
      );

      // Copy Siri AppIntents + Shared ActivityAttributes + Live Activity Bridge directly into main app target
      const mainAppName = mod.modRequest.projectName || 'EduPi';
      const mainAppDir = path.join(iosRoot, mainAppName);
      if (fs.existsSync(mainAppDir)) {
        fs.copyFileSync(
          path.join(srcRoot, 'EduPiAppIntents', 'EduPiAppIntents.swift'),
          path.join(mainAppDir, 'EduPiAppIntents.swift'),
        );
        fs.copyFileSync(
          path.join(srcRoot, 'Shared', 'EduPiActivityAttributes.swift'),
          path.join(mainAppDir, 'EduPiActivityAttributes.swift'),
        );
        fs.copyFileSync(
          path.join(srcRoot, 'EduPiLiveActivity', 'EduPiLiveActivityBridge.swift'),
          path.join(mainAppDir, 'EduPiLiveActivityBridge.swift'),
        );
      }

      return mod;
    },
  ]);

  // 3. Wire AppIntents + LiveActivity into main target + both extension targets into the generated Xcode project
  config = withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const mainAppName = mod.modRequest.projectName || 'EduPi';
    const mainTarget = project.getFirstTarget();
    const mainGroup = project.pbxGroupByName(mainAppName);
    if (mainTarget && mainGroup) {
      const groupKey = project.findPBXGroupKey({ name: mainAppName });
      if (groupKey) {
        for (const fn of [
          'EduPiAppIntents.swift',
          'EduPiActivityAttributes.swift',
          'EduPiLiveActivityBridge.swift',
        ]) {
          project.addSourceFile(
            `${mainAppName}/${fn}`,
            { target: mainTarget.uuid },
            groupKey,
          );
        }
      }
    }
    addExtensionTarget(project, {
      name: 'EduPiWidget',
      bundleId: `${mainBundleId}.widget`,
      swiftFileNames: ['EduPiActivityAttributes.swift', 'EduPiWidget.swift'],
      teamId,
      shortVersion,
      buildVersion,
      frameworks: ['WidgetKit.framework', 'SwiftUI.framework', 'ActivityKit.framework'],
    });
    addExtensionTarget(project, {
      name: 'EduPiShare',
      bundleId: `${mainBundleId}.share`,
      swiftFileNames: ['ShareViewController.swift'],
      teamId,
      shortVersion,
      buildVersion,
      frameworks: ['UniformTypeIdentifiers.framework'],
    });
    return mod;
  });

  return config;
}

module.exports = withEduPiExtensions;
