#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Taille, position et état agrandi de la fenêtre : enregistrés à la fermeture, rétablis au lancement suivant
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());
    builder
        .setup(|app| {
            // Mise à jour de l'app : vérifie latest.json sur GitHub (voir plugins.updater dans tauri.conf.json),
            // puis process permet de relancer l'app une fois la nouvelle version installée.
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![calculate_damage, read_data, write_data, clear_data])
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}


#[derive(serde::Serialize)]
struct DamageResult {
    min_damage: i64,
    max_damage: i64,
}


/// Dégâts d'une valeur de base, arrondis une seule fois à la fin :
/// floor( (base × (100 + stat + puissance) / 100 + dommages fixes) × (100 + dommages %) / 100 × (100 + dommages finaux) / 100 )
/// Calcul exact en entiers (les valeurs saisies sont entières) : une seule division, sans erreur d'arrondi
/// des nombres à virgule (40 × 1,1 × 1,1 vaut 48,400000000000006 en virgule flottante).
fn damage(base: i128, stat: i128, power: i128, flat: i128, percent: i128, final_damage: i128) -> i64 {
    let numerator = (base * (100 + stat + power) + 100 * flat) * (100 + percent) * (100 + final_damage);
    numerator.div_euclid(1_000_000) as i64
}

/// Soins : la même commande avec power = 0, flat_damage = Soins, percent_damage = 0 et final_damage = 0.
#[tauri::command]
fn calculate_damage(
    base_min: f64,
    base_max: f64,
    stat: f64,
    power: f64,
    flat_damage: f64,
    percent_damage: f64, // dommages % (Sorts + Mêlée ou Distance, additionnés)
    final_damage: f64,   // dommages finaux %
) -> Result<DamageResult, String> {
    let values = [base_min, base_max, stat, power, flat_damage, percent_damage, final_damage];
    if values.iter().any(|value| !value.is_finite() || *value < 0.0) {
        return Err("Les valeurs doivent être des nombres positifs ou nuls.".into());
    }
    if values.iter().any(|value| value.fract() != 0.0) {
        return Err("Les valeurs doivent être des nombres entiers.".into());
    }
    if base_min > base_max {
        return Err("La base minimum doit être inférieure ou égale à la base maximum.".into());
    }
    let [stat, power, flat, percent, final_damage] =
        [stat, power, flat_damage, percent_damage, final_damage].map(|value| value as i128);
    Ok(DamageResult {
        min_damage: damage(base_min as i128, stat, power, flat, percent, final_damage),
        max_damage: damage(base_max as i128, stat, power, flat, percent, final_damage),
    })
}

#[cfg(test)]
mod tests {
    use super::damage;

    #[test]
    fn exemples_de_la_formule() {
        // base 10, stat 100, puissance 100, dommages 10, dommages % 10, dommages finaux 10 -> 48,4 -> 48
        assert_eq!(damage(10, 100, 100, 10, 10, 10), 48);
        // critique : base 20, dommages 10 + dommages critiques 10 -> 96,8 -> 96
        assert_eq!(damage(20, 100, 100, 20, 10, 10), 96);
        // sans dommages % ni finaux : l'ancienne formule (10 × 2 = 20)
        assert_eq!(damage(10, 100, 0, 0, 0, 0), 20);
        // 10 % de dommages finaux seuls : 20 -> 22
        assert_eq!(damage(10, 100, 0, 0, 0, 10), 22);
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Données du jeu mises à jour par l'app (sorts, objets…), rangées dans le dossier de données de l'application
// (ex. %APPDATA%/fr.az.dofusdamagecalculator/data sous Windows). L'instantané livré avec l'app sert tant qu'un
// fichier n'y a pas encore été écrit.

/// Nom de fichier relatif sûr : lettres, chiffres, « - », « _ », « . » et « / » ; ni chemin absolu ni « .. ».
fn data_path(app: &tauri::AppHandle, name: &str) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    let valid = !name.is_empty()
        && name.len() <= 200
        && !name.starts_with('/')
        && name.split('/').all(|part| !part.is_empty() && part != "." && part != "..")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/'));
    if !valid {
        return Err(format!("Nom de fichier de données invalide : {name}"));
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("data");
    Ok(dir.join(name))
}

/// Contenu d'un fichier de données mis à jour, ou None s'il n'existe pas encore.
#[tauri::command]
fn read_data(app: tauri::AppHandle, name: String) -> Result<Option<String>, String> {
    let path = data_path(&app, &name)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Lecture de {name} impossible : {e}")),
    }
}

/// Écrit un fichier de données : d'abord dans un fichier temporaire, puis renommage (jamais de fichier à moitié écrit).
#[tauri::command]
fn write_data(app: tauri::AppHandle, name: String, content: String) -> Result<(), String> {
    let path = data_path(&app, &name)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Dossier de données impossible à créer : {e}"))?;
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, content).map_err(|e| format!("Écriture de {name} impossible : {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Écriture de {name} impossible : {e}"))
}

/// Efface les données mises à jour (dossier « data » de l'app) : utilisé quand un instantané plus récent est livré,
/// pour ne pas mélanger des fichiers construits sur l'ancien instantané avec le nouveau.
#[tauri::command]
fn clear_data(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("data");
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Effacement des données impossible : {e}")),
    }
}
