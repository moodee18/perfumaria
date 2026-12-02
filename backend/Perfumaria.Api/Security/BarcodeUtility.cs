using System.Text.RegularExpressions;

namespace Perfumaria.Api.Security;

public static partial class BarcodeUtility
{
    public const long MaxEan13Sequence = 99_999_999_999L;

    [GeneratedRegex("^2[0-9]{12}$")]
    private static partial Regex InternalEan13Regex();

    [GeneratedRegex("^(ESE|MAT|ENV)-[0-9]{6,9}$")]
    private static partial Regex RawMaterialCode128Regex();

    public static bool IsInternalEan13(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || !InternalEan13Regex().IsMatch(value))
            return false;

        var weightedSum = 0;
        for (var i = 0; i < 12; i++)
        {
            var digit = value[i] - '0';
            weightedSum += digit * (i % 2 == 0 ? 1 : 3);
        }

        var expectedCheckDigit = (10 - (weightedSum % 10)) % 10;
        return (value[12] - '0') == expectedCheckDigit;
    }

    public static string CreateInternalEan13(long sequence)
    {
        if (sequence < 1 || sequence > MaxEan13Sequence)
            throw new ArgumentOutOfRangeException(nameof(sequence), "La secuencia EAN-13 interna se agotó.");

        var payload = $"2{sequence:D11}";
        var weightedSum = 0;
        for (var i = 0; i < 12; i++)
        {
            weightedSum += (payload[i] - '0') * (i % 2 == 0 ? 1 : 3);
        }

        var checkDigit = (10 - (weightedSum % 10)) % 10;
        return $"{payload}{checkDigit}";
    }

    public static string CreateRawMaterialBarcode(string materialType, long sequence)
    {
        var prefix = materialType switch
        {
            "ESSENCE" => "ESE",
            "CONTAINER" or "ATOMIZER" or "CAP" or "PACKAGING" => "ENV",
            _ => "MAT"
        };
        return $"{prefix}-{sequence:D6}";
    }

    public static bool IsValidRawMaterialBarcode(string? value) =>
        !string.IsNullOrWhiteSpace(value) && (RawMaterialCode128Regex().IsMatch(value) || IsInternalEan13(value));
}
