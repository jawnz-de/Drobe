import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let bridge = CAPBridgeViewController()
        window?.rootViewController = bridge
        window?.makeKeyAndVisible()
        hideKeyboardBar(bridge)

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    // Mit Szenen ruft iOS applicationDidBecomeActive nicht auf: die Brücke zur Web-App muss hier verbunden werden
    func sceneDidBecomeActive(_ scene: UIScene) {
        JawnzPush.shared.attach()
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// Die Leiste mit Pfeilen und Haken über der Tastatur ausblenden. iOS zeigt sie für Eingabefelder in Webseiten;
// die Ansicht, die sie liefert, bekommt dafür eine Unterklasse, die „keine Leiste“ antwortet.
private func hideKeyboardBar(_ controller: CAPBridgeViewController) {
    controller.loadViewIfNeeded()
    guard let content = controller.webView?.scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }),
          let base = object_getClass(content) else { return }
    let name = "JawnzContentViewOhneLeiste"
    var cls: AnyClass? = NSClassFromString(name)
    if cls == nil, let sub = objc_allocateClassPair(base, name, 0) {
        let none: @convention(block) (AnyObject) -> UIView? = { _ in nil }
        class_addMethod(sub, #selector(getter: UIResponder.inputAccessoryView), imp_implementationWithBlock(none), "@@:")
        objc_registerClassPair(sub)
        cls = sub
    }
    if let cls = cls { object_setClass(content, cls) }
}
