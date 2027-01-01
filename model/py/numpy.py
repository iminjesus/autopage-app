"""
Just enough of numpy for homr's writer, so that homr's own files can be
shipped here exactly as homr wrote them.

`homr/music_xml/tokens.py` reaches for `numpy.median` four times and for
nothing else in the package. Carrying numpy into a browser for four calls
would be most of a megabyte for something the standard library already
has — but editing that one line out of homr's file would make this a
changed copy of the homr Library, and there is no reason to hold one.
So the file is untouched and this module answers to the name instead.

This file is not homr's. It is Volti's, and it is an Independent Module
in the sense of homr's LICENSE_EXCEPTION.md: it contains no part of the
homr Library and is only called by it.
"""

from statistics import median as _median


def median(values):
    return _median(values)
