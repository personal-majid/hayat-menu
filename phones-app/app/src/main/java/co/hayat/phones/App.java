package co.hayat.phones;

/** v455: which of the two apps this is (one code, two builds). */
final class App {
  /** Hayat Cashier: no remote control, no mic, no device admin; reads SMS and bill photos */
  static final boolean CASH = "cashier".equals(BuildConfig.FLAVOR);
  static final String NAME = CASH ? "Hayat Cashier" : "Hayat Phones";
  /** website files for the update check */
  static final String APK = CASH ? "hayat-cashier.apk" : "hayat-phones.apk";
  static final String VER = CASH ? "cashier-version.json" : "phones-version.json";
  private App() { }
}
