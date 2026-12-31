<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/** Thrown at the end of a transaction that was only to see what it would do: nothing of it stays. */
final class Previewed extends \Exception
{
}
