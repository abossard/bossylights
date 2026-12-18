// The `Math` functions that the scripts of the fork call and that an engine can round in its
// own way: `pow`, `sin`, `cos`, `exp`, `atan2`, `log10` and `hypot` (and `log`, `atan`, `tan`).
//
// This file is for one experiment only. Each function here uses only + - * / and `sqrt`.
// Each engine must round these in the same way (IEEE 754). Thus 2 engines that run this file
// get equal results from `Math`. If their cells are then equal, the `Math` functions of the
// engines are the cause of each cell that differs without this file.
//
// The functions are correct to about 15 digits. They are not for the product.
(function () {
    var PI = 3.141592653589793, HALF_PI = 1.5707963267948966, TWO_PI = 6.283185307179586;
    var LN2 = 0.6931471805599453, LN10 = 2.302585092994046;

    // value * 2^power, in exact steps.
    function scale(value, power) {
        while (power > 0) { value *= 2; power--; }
        while (power < 0) { value /= 2; power++; }
        return value;
    }

    function sin(x) {
        if (x !== x || x === Infinity || x === -Infinity) return NaN;
        var r = x - Math.round(x / TWO_PI) * TWO_PI;
        if (r > HALF_PI) r = PI - r; else if (r < -HALF_PI) r = -PI - r;
        var square = r * r, term = r, sum = r, n;
        for (n = 1; n <= 12; n++) { term = -term * square / ((2 * n) * (2 * n + 1)); sum += term; }
        return sum;
    }

    function cos(x) { return sin(x + HALF_PI); }

    function exp(x) {
        if (x !== x) return NaN;
        if (x > 709.782712893384) return Infinity;
        if (x < -745.1332191019411) return 0;
        var power = Math.round(x / LN2), r = x - power * LN2, term = 1, sum = 1, n;
        for (n = 1; n <= 20; n++) { term = term * r / n; sum += term; }
        return scale(sum, power);
    }

    function log(x) {
        if (x !== x || x < 0) return NaN;
        if (x === 0) return -Infinity;
        if (x === Infinity) return Infinity;
        var power = 0;
        while (x >= 1.4142135623730951) { x /= 2; power++; }
        while (x < 0.7071067811865476) { x *= 2; power--; }
        var y = (x - 1) / (x + 1), square = y * y, term = y, sum = y, n;
        for (n = 1; n <= 30; n++) { term *= square; sum += term / (2 * n + 1); }
        return 2 * sum + power * LN2;
    }

    function pow(x, y) {
        if (y === 0) return 1;
        if (x !== x || y !== y) return NaN;
        if (y === Math.floor(y) && Math.abs(y) <= 64) {
            var result = 1, base = x, n = Math.abs(y);
            while (n > 0) { if (n % 2 === 1) result *= base; base *= base; n = Math.floor(n / 2); }
            return y < 0 ? 1 / result : result;
        }
        if (x === 0) return y > 0 ? 0 : Infinity;
        if (x === Infinity) return y > 0 ? Infinity : 0;
        if (x < 0) {
            if (y !== Math.floor(y)) return NaN;
            return y % 2 === 0 ? exp(y * log(-x)) : -exp(y * log(-x));
        }
        return exp(y * log(x));
    }

    function atan(x) {
        if (x !== x) return NaN;
        if (x > 1e150) return HALF_PI;
        if (x < -1e150) return -HALF_PI;
        var halvings = 0;
        while (Math.abs(x) > 0.2) { x = x / (1 + Math.sqrt(1 + x * x)); halvings++; }
        var square = x * x, term = x, sum = x, n;
        for (n = 1; n <= 14; n++) { term = -term * square; sum += term / (2 * n + 1); }
        return scale(sum, halvings);
    }

    function atan2(y, x) {
        if (x !== x || y !== y) return NaN;
        if (x > 0) return atan(y / x);
        if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
        return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
    }

    Math.sin = sin;
    Math.cos = cos;
    Math.tan = function (x) { return sin(x) / cos(x); };
    Math.exp = exp;
    Math.log = log;
    Math.log10 = function (x) { return log(x) / LN10; };
    Math.pow = pow;
    Math.atan = atan;
    Math.atan2 = atan2;
    Math.hypot = function () {
        var sum = 0, at;
        for (at = 0; at < arguments.length; at++) sum += arguments[at] * arguments[at];
        return Math.sqrt(sum);
    };
})();
