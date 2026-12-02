// En version compilée (release), l'app est une application Windows « fenêtrée » : sans cette ligne, Windows ouvre
// aussi une console noire à côté de la fenêtre. En dev (debug), la console reste pour voir les logs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    dofus_build_lib::run();
}
