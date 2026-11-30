package tn.oliveconnect.resource.validation;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import tn.oliveconnect.common.error.ApiException;

/**
 * Règles de validation et de normalisation partagées entre ResourceService et ImportService (R4).
 */
public final class ResourceValidator {

    private static final Pattern PLATE_PATTERN = Pattern.compile("^(\\d{1,3})\\s*TUN\\s*(\\d{1,4})$", Pattern.CASE_INSENSITIVE);
    private static final Pattern NAME_PATTERN = Pattern.compile("^[\\p{L}\\p{N}\\s'-]{2,100}$");
    private static final Pattern PHONE_PATTERN = Pattern.compile("^(\\+216)?([2-9]\\d{7})$");
    private static final Pattern SKILL_PATTERN = Pattern.compile("^[A-Z_]{2,30}$");
    private static final Pattern BIN_CODE_PATTERN = Pattern.compile("^BIN-(\\d{1,4})$", Pattern.CASE_INSENSITIVE);

    private ResourceValidator() {}

    public static String normalizeRegistration(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.validation("registration", "Obligatoire");
        }
        Matcher m = PLATE_PATTERN.matcher(raw.trim());
        if (!m.matches()) {
            throw ApiException.validation("registration", "Format attendu : 123 TUN 4567");
        }
        return m.group(1) + " TUN " + m.group(2);
    }

    public static String validateWorkerName(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.validation("fullName", "Obligatoire");
        }
        String trimmed = raw.trim();
        if (!NAME_PATTERN.matcher(trimmed).matches()) {
            throw ApiException.validation("fullName", "2 à 100 caractères (lettres, chiffres, espaces, ' et -)");
        }
        return trimmed;
    }

    public static String normalizePhone(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.validation("phone", "Obligatoire");
        }
        String compact = raw.replaceAll("[\\s.-]", "");
        Matcher m = PHONE_PATTERN.matcher(compact);
        if (!m.matches()) {
            throw ApiException.validation("phone", "Numéro tunisien invalide (ex. +216 98 123 456)");
        }
        String digits = m.group(2);
        return "+216 " + digits.substring(0, 2) + " " + digits.substring(2, 5) + " " + digits.substring(5, 8);
    }

    public static List<String> normalizeSkills(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            throw ApiException.validation("skills", "Au moins une compétence requise");
        }
        Set<String> dedup = new LinkedHashSet<>();
        for (String item : raw) {
            if (item == null || item.isBlank()) continue;
            String upper = item.trim().toUpperCase(Locale.ROOT);
            if (!SKILL_PATTERN.matcher(upper).matches()) {
                throw ApiException.validation("skills", "Compétence invalide : " + item + " (majuscules/underscore, 2-30 car.)");
            }
            dedup.add(upper);
        }
        if (dedup.isEmpty() || dedup.size() > 10) {
            throw ApiException.validation("skills", "1 à 10 compétences autorisées");
        }
        return new ArrayList<>(dedup);
    }

    public static String normalizeBinCode(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.validation("code", "Obligatoire");
        }
        Matcher m = BIN_CODE_PATTERN.matcher(raw.trim());
        if (!m.matches()) {
            throw ApiException.validation("code", "Format attendu : BIN-001 (1 à 4 chiffres)");
        }
        return "BIN-" + m.group(1);
    }
}
